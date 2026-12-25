import type {
  BacktestEquityPoint, BacktestMetrics, BacktestTrade, Bar, PineLabelDrawing, PineShapePoint, ScriptTradeMarker,
} from "../types/market";

export interface SignalBacktestParams {
  bars: Bar[]; shapes: PineShapePoint[]; labels: PineLabelDrawing[];
  code?: string; initialCash: number; commissionRate: number; slippageBps: number;
}
export interface SignalBacktestResult {
  trades: BacktestTrade[]; equityCurve: BacktestEquityPoint[]; metrics: BacktestMetrics; markers: ScriptTradeMarker[]; signalCount: number;
}
type SignalKind = "long_entry" | "short_entry" | "exit_long" | "exit_short" | "exit_any";
interface BarSignals { longEntry: boolean; shortEntry: boolean; exitLong: boolean; exitShort: boolean; exitAny: boolean; }

const toSec = (val: number) => (val > 1e12 ? Math.floor(val / 1000) : Math.floor(val));

function classifySignalText(rawText: string, rawTitle = ""): SignalKind | null {
  const cands = [String(rawText || "").split("\n")[0].trim(), String(rawTitle || "").trim()].filter(Boolean);
  for (const s of cands) {
    if (/exit\s*(l|long)|close\s*long|平多/i.test(s)) return "exit_long";
    if (/exit\s*(s|short)|close\s*short|平空/i.test(s)) return "exit_short";
    if (/^(exit|close|平仓|平)$/i.test(s)) return "exit_any";
  }
  for (const s of cands) {
    if (/(exit|close|平)/i.test(s)) continue;
    if (/^(buy\+?|long\+?)\b|long\s*entry|strong\s*long|买入|做多/i.test(s)) return "long_entry";
    if (/^(sell\+?|short\+?)\b|short\s*entry|strong\s*short|卖出|做空/i.test(s)) return "short_entry";
  }
  return null;
}

function resolveLabelTimestamp(lb: PineLabelDrawing, bars: Bar[], tsSet: Set<number>): number | null {
  const xloc = String(lb.xloc || "").toLowerCase();
  if (xloc === "bt" || xloc === "bar_time" || Math.abs(lb.x) > 1e8) { const sec = toSec(lb.x); return tsSet.has(sec) ? sec : null; }
  const idx = Math.round(lb.x);
  return idx >= 0 && idx < bars.length ? bars[idx].ts : null;
}

const KIND_FIELD: Record<SignalKind, keyof BarSignals> = {
  long_entry: "longEntry", short_entry: "shortEntry", exit_long: "exitLong", exit_short: "exitShort", exit_any: "exitAny",
};

export function simulateIndicatorSignalBacktest(params: SignalBacktestParams): SignalBacktestResult | null {
  const { bars, shapes, labels, code, initialCash, commissionRate, slippageBps } = params;
  if (bars.length === 0) return null;

  const tsSet = new Set(bars.map((b) => b.ts));
  const signalMap = new Map<number, BarSignals>();
  const mark = (ts: number, kind: SignalKind) => {
    let slot = signalMap.get(ts);
    if (!slot) { slot = { longEntry: false, shortEntry: false, exitLong: false, exitShort: false, exitAny: false }; signalMap.set(ts, slot); }
    slot[KIND_FIELD[kind]] = true;
    return 1;
  };

  let signalCount = 0;
  for (const sh of shapes) {
    const ts = toSec(sh.time);
    const kind = tsSet.has(ts) ? classifySignalText(sh.text, sh.title) : null;
    if (kind) signalCount += mark(ts, kind);
  }
  for (const lb of labels) {
    const ts = resolveLabelTimestamp(lb, bars, tsSet);
    if (ts === null) continue;
    const ex = signalMap.get(ts);
    if (ex && (ex.longEntry || ex.shortEntry || ex.exitLong || ex.exitShort || ex.exitAny)) continue;
    const kind = classifySignalText(lb.text);
    if (kind) signalCount += mark(ts, kind);
  }
  if (signalCount === 0 && (!code || !(/plotshape\s*\(/i.test(code) || /alertcondition\s*\(/i.test(code) || /\b(BUY|SELL)\b/.test(code)))) return null;

  const cash0 = Math.max(100, initialCash || 100000), comm = Math.max(0, commissionRate || 0), slip = Math.max(0, (slippageBps || 0) / 10000);
  let equity = cash0, posSide: "long" | "short" | null = null, posQty = 0, posEntryPrice = 0, posEntryTime = 0, posEntryFee = 0, peakEquity = cash0, maxDrawdownPct = 0;
  const trades: BacktestTrade[] = [], markers: ScriptTradeMarker[] = [], equityCurve: BacktestEquityPoint[] = [];

  const closePosition = (exitPriceRaw: number, exitTime: number) => {
    if (!posSide || posQty <= 0) return;
    const exitPrice = posSide === "long" ? exitPriceRaw * (1 - slip) : exitPriceRaw * (1 + slip);
    const grossPnl = (posSide === "long" ? exitPrice - posEntryPrice : posEntryPrice - exitPrice) * posQty;
    const exitFee = exitPrice * posQty * comm, netPnl = grossPnl - posEntryFee - exitFee;
    equity += grossPnl - exitFee;
    trades.push({
      side: posSide, size: Number(posQty.toFixed(4)), entry_time: posEntryTime, exit_time: exitTime,
      entry_price: Number(posEntryPrice.toFixed(4)), exit_price: Number(exitPrice.toFixed(4)),
      pnl: Number(netPnl.toFixed(2)), return_pct: Number(((netPnl / Math.max(1e-8, posEntryPrice * posQty)) * 100).toFixed(2)),
    });
    markers.push({ time: exitTime, position: posSide === "long" ? "aboveBar" : "belowBar", shape: posSide === "long" ? "arrowDown" : "arrowUp", color: netPnl >= 0 ? "#26a69a" : "#f59e0b", text: "Exit" });
    posSide = null; posQty = 0; posEntryPrice = 0; posEntryTime = 0; posEntryFee = 0;
  };

  const openPosition = (side: "long" | "short", entryPriceRaw: number, entryTime: number) => {
    const entryPrice = side === "long" ? entryPriceRaw * (1 + slip) : entryPriceRaw * (1 - slip);
    if (!(entryPrice > 0) || !(equity > 0)) return;
    const alloc = equity * 0.95, entryFee = alloc * comm;
    equity -= entryFee; posSide = side; posQty = alloc / entryPrice; posEntryPrice = entryPrice; posEntryTime = entryTime; posEntryFee = entryFee;
    markers.push({ time: entryTime, position: side === "long" ? "belowBar" : "aboveBar", shape: side === "long" ? "arrowUp" : "arrowDown", color: side === "long" ? "#26a69a" : "#ef5350", text: side === "long" ? "Buy" : "Short" });
  };

  for (const b of bars) {
    const sig = signalMap.get(b.ts);
    if (sig) {
      if ((posSide === "long" && (sig.exitLong || sig.exitAny || sig.shortEntry)) || (posSide === "short" && (sig.exitShort || sig.exitAny || sig.longEntry))) closePosition(b.close, b.ts);
      if (!posSide) { if (sig.longEntry && !sig.shortEntry) openPosition("long", b.close, b.ts); else if (sig.shortEntry && !sig.longEntry) openPosition("short", b.close, b.ts); }
    }
    const unrealized = posSide === "long" ? (b.close - posEntryPrice) * posQty : posSide === "short" ? (posEntryPrice - b.close) * posQty : 0;
    const curEquity = Math.max(0, equity + unrealized);
    if (curEquity > peakEquity) peakEquity = curEquity;
    const ddPct = peakEquity > 0 ? ((peakEquity - curEquity) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    equityCurve.push({ time: b.ts, equity: Number(curEquity.toFixed(2)) });
  }
  if (posSide) {
    const lastBar = bars[bars.length - 1];
    closePosition(lastBar.close, lastBar.ts);
    if (equityCurve.length > 0) equityCurve[equityCurve.length - 1] = { time: lastBar.ts, equity: Number(Math.max(0, equity).toFixed(2)) };
  }

  const finalEquity = equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].equity : cash0;
  const totalReturnPct = cash0 > 0 ? ((finalEquity - cash0) / cash0) * 100 : 0;
  const spanDays = (bars[bars.length - 1].ts - bars[0].ts) / 86400;
  const annualReturnPct = spanDays >= 1 && finalEquity > 0 && cash0 > 0 ? (Math.pow(finalEquity / cash0, 365 / spanDays) - 1) * 100 : totalReturnPct;
  const winTrades = trades.filter((t) => t.pnl > 0), lossTrades = trades.filter((t) => t.pnl < 0);
  const grossProfit = winTrades.reduce((s, t) => s + t.pnl, 0), grossLoss = Math.abs(lossTrades.reduce((s, t) => s + t.pnl, 0));
  const barReturns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) if (equityCurve[i - 1].equity > 0) barReturns.push((equityCurve[i].equity - equityCurve[i - 1].equity) / equityCurve[i - 1].equity);
  let sharpeRatio = 0;
  if (barReturns.length >= 2) {
    const mean = barReturns.reduce((s, r) => s + r, 0) / barReturns.length;
    const std = Math.sqrt(barReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / (barReturns.length - 1));
    if (std > 1e-12) sharpeRatio = (mean / std) * Math.sqrt(Math.max(1, spanDays > 0 ? (bars.length / spanDays) * 252 : 252));
  }
  markers.sort((a, b) => a.time - b.time);
  return {
    trades, equityCurve, markers, signalCount,
    metrics: {
      total_return_pct: Number(totalReturnPct.toFixed(2)),
      annual_return_pct: Number((Number.isFinite(annualReturnPct) ? Math.max(-100, Math.min(9999, annualReturnPct)) : 0).toFixed(2)),
      win_rate_pct: Number((trades.length > 0 ? (winTrades.length / trades.length) * 100 : 0).toFixed(2)),
      profit_factor: Number((grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0).toFixed(2)),
      max_drawdown_pct: Number(maxDrawdownPct.toFixed(2)),
      sharpe_ratio: Number((Number.isFinite(sharpeRatio) ? sharpeRatio : 0).toFixed(2)),
      total_trades: trades.length, final_equity: Number(finalEquity.toFixed(2)),
    },
  };
}
