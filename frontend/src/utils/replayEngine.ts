import type { Bar } from "../types/market";

export interface ReplayPosition {
  side: "long" | "short";
  qty: number;
  entryPrice: number;
  entryTime: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface ReplayTrade {
  id: string;
  side: "long" | "short";
  qty: number;
  entryPrice: number;
  entryTime: number;
  exitPrice: number;
  exitTime: number;
  pnl: number;
  pnlPct: number;
  reason: "manual" | "tp" | "sl";
}

export interface ReplayAccountState {
  initialBalance: number;
  balance: number;
  position: ReplayPosition | null;
  trades: ReplayTrade[];
  equityCurve: Array<{ time: number; equity: number }>;
}

export function sliceReplayBars(allBars: Bar[], cutoffIndex: number): Bar[] {
  if (allBars.length === 0 || cutoffIndex < 0) return [];
  return allBars.slice(0, Math.min(allBars.length - 1, Math.floor(cutoffIndex)) + 1);
}

export function createInitialReplayAccount(initialBalance = 100000): ReplayAccountState {
  return { initialBalance, balance: initialBalance, position: null, trades: [], equityCurve: [] };
}

function calcUnrealizedPnl(pos: ReplayPosition | null, price: number): number {
  if (!pos) return 0;
  return pos.side === "long" ? (price - pos.entryPrice) * pos.qty : (pos.entryPrice - price) * pos.qty;
}

export function closeReplayPosition(
  account: ReplayAccountState,
  bar: Bar,
  overrideExitPrice?: number,
  reason: "manual" | "tp" | "sl" = "manual"
): ReplayAccountState {
  const pos = account.position;
  if (!pos) return account;
  const exitPrice = overrideExitPrice ?? bar.close;
  const pnl = calcUnrealizedPnl(pos, exitPrice);
  const notional = pos.entryPrice * pos.qty;
  const nextBalance = account.balance + pnl;
  return {
    ...account,
    balance: nextBalance,
    position: null,
    trades: [
      ...account.trades,
      {
        id: `rt-${bar.ts}-${account.trades.length + 1}`,
        side: pos.side,
        qty: pos.qty,
        entryPrice: pos.entryPrice,
        entryTime: pos.entryTime,
        exitPrice,
        exitTime: bar.ts,
        pnl,
        pnlPct: notional > 0 ? (pnl / notional) * 100 : 0,
        reason,
      },
    ],
    equityCurve: [...account.equityCurve, { time: bar.ts, equity: nextBalance }],
  };
}

export function openReplayPosition(
  account: ReplayAccountState,
  side: "long" | "short",
  qty: number,
  bar: Bar,
  slPct?: number,
  tpPct?: number
): ReplayAccountState {
  if (qty <= 0) return account;
  const working = account.position ? closeReplayPosition(account, bar, bar.close, "manual") : account;
  const entry = bar.close;
  return {
    ...working,
    position: {
      side,
      qty,
      entryPrice: entry,
      entryTime: bar.ts,
      stopLoss: slPct && slPct > 0 ? (side === "long" ? entry * (1 - slPct / 100) : entry * (1 + slPct / 100)) : undefined,
      takeProfit: tpPct && tpPct > 0 ? (side === "long" ? entry * (1 + tpPct / 100) : entry * (1 - tpPct / 100)) : undefined,
    },
    equityCurve: working.equityCurve.length === 0 ? [{ time: bar.ts, equity: working.balance }] : working.equityCurve,
  };
}

/**
 * Checks whether stop-loss or take-profit is triggered on replay step (conservative: SL takes priority; gaps fill at bar open).
 */
export function evaluateBarStopTake(account: ReplayAccountState, bar: Bar): ReplayAccountState {
  const pos = account.position;
  if (!pos) {
    return { ...account, equityCurve: [...account.equityCurve, { time: bar.ts, equity: account.balance }] };
  }

  if (pos.side === "long") {
    if (pos.stopLoss !== undefined && bar.low <= pos.stopLoss) {
      return closeReplayPosition(account, bar, Math.min(bar.open, pos.stopLoss), "sl");
    }
    if (pos.takeProfit !== undefined && bar.high >= pos.takeProfit) {
      return closeReplayPosition(account, bar, Math.max(bar.open, pos.takeProfit), "tp");
    }
  } else {
    if (pos.stopLoss !== undefined && bar.high >= pos.stopLoss) {
      return closeReplayPosition(account, bar, Math.max(bar.open, pos.stopLoss), "sl");
    }
    if (pos.takeProfit !== undefined && bar.low <= pos.takeProfit) {
      return closeReplayPosition(account, bar, Math.min(bar.open, pos.takeProfit), "tp");
    }
  }

  return {
    ...account,
    equityCurve: [...account.equityCurve, { time: bar.ts, equity: account.balance + calcUnrealizedPnl(pos, bar.close) }],
  };
}

export interface ReplayStats {
  unrealizedPnl: number;
  realizedPnl: number;
  totalEquity: number;
  totalReturnPct: number;
  totalTrades: number;
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
}

export function computeReplayStats(account: ReplayAccountState, currentPrice: number): ReplayStats {
  const unrealizedPnl = calcUnrealizedPnl(account.position, currentPrice);
  const realizedPnl = account.balance - account.initialBalance;
  const totalEquity = account.balance + unrealizedPnl;
  const totalReturnPct = account.initialBalance > 0 ? ((totalEquity - account.initialBalance) / account.initialBalance) * 100 : 0;
  const wins = account.trades.filter((t) => t.pnl > 0);
  const losses = account.trades.filter((t) => t.pnl < 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));

  let peak = account.initialBalance;
  let maxDd = 0;
  for (const pt of account.equityCurve) {
    if (pt.equity > peak) peak = pt.equity;
    if (peak > 0) maxDd = Math.max(maxDd, ((peak - pt.equity) / peak) * 100);
  }
  return {
    unrealizedPnl,
    realizedPnl,
    totalEquity,
    totalReturnPct,
    totalTrades: account.trades.length,
    winRate: account.trades.length > 0 ? (wins.length / account.trades.length) * 100 : 0,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0,
    maxDrawdownPct: maxDd,
  };
}
