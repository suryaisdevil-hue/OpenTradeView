import { RotateCcw, TrendingDown, TrendingUp, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import { formatPrice, formatUnixTime } from "../utils/time";

export function PaperTradingPanel() {
  const pane = useActivePane();
  const {
    paperSnapshot, paperLoading, quotes, timezone, colorScheme,
    loadPaperAccount, placePaperOrder, cancelPaperOrder, closePaperPosition,
    updatePaperPositionSlTp, resetPaperAccount, setSymbol,
  } = useAppStore(
    useShallow((s) => ({
      paperSnapshot: s.paperSnapshot, paperLoading: s.paperLoading, quotes: s.quotes,
      timezone: s.timezone, colorScheme: s.colorScheme, loadPaperAccount: s.loadPaperAccount,
      placePaperOrder: s.placePaperOrder, cancelPaperOrder: s.cancelPaperOrder,
      closePaperPosition: s.closePaperPosition, updatePaperPositionSlTp: s.updatePaperPositionSlTp,
      resetPaperAccount: s.resetPaperAccount, setSymbol: s.setSymbol,
    }))
  );

  const [tab, setTab] = useState<"positions" | "orders" | "history">("positions");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [qtyInput, setQtyInput] = useState("10");
  const [limitInput, setLimitInput] = useState("");
  const [slInput, setSlInput] = useState("");
  const [tpInput, setTpInput] = useState("");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [editSlTp, setEditSlTp] = useState<Record<string, { sl: string; tp: string }>>({});

  useEffect(() => { if (!paperSnapshot) void loadPaperAccount(); }, [paperSnapshot, loadPaperAccount]);

  const currentBarPrice = pane.bars[pane.bars.length - 1]?.close ?? null;
  const activeQuotePrice = quotes[pane.symbol]?.price ?? currentBarPrice;

  const summary = useMemo(() => {
    const acc = paperSnapshot?.account, positions = paperSnapshot?.positions ?? [], orders = paperSnapshot?.orders ?? [];
    if (!acc) return { cash: 100000, equity: 100000, unrealized: 0, realized: 0, totalPct: 0 };
    let marketVal = 0, unrealized = 0, realized = 0;
    for (const p of positions) {
      const mark = quotes[p.symbol]?.price ?? (p.symbol === pane.symbol ? currentBarPrice : null) ?? p.avg_price;
      const sq = p.side === "long" ? p.qty : -p.qty;
      marketVal += sq * mark;
      unrealized += (mark - p.avg_price) * sq;
    }
    for (const o of orders) if (o.status === "filled" && typeof o.realized_pnl === "number") realized += o.realized_pnl;
    const equity = acc.cash + marketVal;
    return { cash: acc.cash, equity, unrealized, realized, totalPct: acc.initial_cash > 0 ? ((equity - acc.initial_cash) / acc.initial_cash) * 100 : 0 };
  }, [paperSnapshot, quotes, pane.symbol, currentBarPrice]);

  const positions = paperSnapshot?.positions ?? [];
  const pendingOrders = (paperSnapshot?.orders ?? []).filter((o) => o.status === "pending");
  const filledHistory = (paperSnapshot?.orders ?? []).filter((o) => o.status !== "pending");
  const upCls = colorScheme === "intl" ? "text-[#26a69a]" : "text-[#ef5350]";
  const downCls = colorScheme === "intl" ? "text-[#ef5350]" : "text-[#26a69a]";

  const submitOrder = async (side: "buy" | "sell") => {
    setErrMsg(null);
    const qty = Number(qtyInput);
    if (!Number.isFinite(qty) || qty <= 0) { setErrMsg("Please enter a valid quantity"); return; }
    const limitPrice = orderType === "limit" ? Number(limitInput) : undefined;
    if (orderType === "limit" && (!limitPrice || !Number.isFinite(limitPrice) || limitPrice <= 0)) { setErrMsg("Limit order requires a valid limit price"); return; }
    const sl = slInput.trim() ? Number(slInput) : undefined, tp = tpInput.trim() ? Number(tpInput) : undefined;
    try {
      await placePaperOrder({
        symbol: pane.symbol, side, order_type: orderType, qty, limit_price: limitPrice,
        stop_loss: sl && Number.isFinite(sl) && sl > 0 ? sl : undefined,
        take_profit: tp && Number.isFinite(tp) && tp > 0 ? tp : undefined,
        reference_price: orderType === "market" && activeQuotePrice ? activeQuotePrice : undefined,
      });
      setSlInput(""); setTpInput("");
    } catch (e) { setErrMsg(e instanceof Error ? e.message : "Order placement failed"); }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 text-xs overflow-hidden">
      <div className="lg:w-72 shrink-0 border border-[var(--tv-border)] rounded bg-[var(--tv-panel)] p-2.5 flex flex-col gap-2 overflow-y-auto">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[var(--tv-text)]">Paper Trading · {pane.symbol}</span>
          <span className="font-mono text-[11px] text-[var(--tv-accent)]">{activeQuotePrice !== null ? `$${formatPrice(activeQuotePrice)}` : "--"}</span>
        </div>
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)]">
          <button type="button" onClick={() => setOrderType("market")} className={`py-1 rounded text-[11px] cursor-pointer ${orderType === "market" ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)]"}`}>Market</button>
          <button type="button" onClick={() => { setOrderType("limit"); if (!limitInput && activeQuotePrice) setLimitInput(activeQuotePrice.toFixed(2)); }} className={`py-1 rounded text-[11px] cursor-pointer ${orderType === "limit" ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)]"}`}>Limit</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-[var(--tv-text-muted)]">Qty (Shares)</label>
            <input type="number" min="0.01" step="any" value={qtyInput} onChange={(e) => setQtyInput(e.target.value)} className="mt-0.5 w-full px-2 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs font-mono outline-none focus:border-[var(--tv-accent)]" />
          </div>
          <div>
            <label className="text-[10px] text-[var(--tv-text-muted)]">{orderType === "limit" ? "Limit Price" : "Ref Price"}</label>
            <input type="number" step="any" disabled={orderType === "market"} value={orderType === "limit" ? limitInput : activeQuotePrice ? activeQuotePrice.toFixed(2) : ""} onChange={(e) => setLimitInput(e.target.value)} placeholder="Auto (Mkt)" className="mt-0.5 w-full px-2 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs font-mono outline-none disabled:opacity-60 focus:border-[var(--tv-accent)]" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[["Stop Loss SL (Opt.)", slInput, setSlInput, "e.g. 180.00"], ["Take Profit TP (Opt.)", tpInput, setTpInput, "e.g. 210.00"]].map(([lbl, v, setV, ph]) => (
            <div key={lbl as string}>
              <label className="text-[10px] text-[var(--tv-text-muted)]">{lbl as string}</label>
              <input type="number" step="any" value={v as string} onChange={(e) => (setV as (x: string) => void)(e.target.value)} placeholder={ph as string} className="mt-0.5 w-full px-2 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs font-mono outline-none focus:border-[var(--tv-accent)]" />
            </div>
          ))}
        </div>
        {errMsg && <div className="p-1.5 rounded bg-[#ef5350]/15 text-[#ef5350] text-[11px]">{errMsg}</div>}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" disabled={paperLoading} onClick={() => void submitOrder("buy")} className="flex items-center justify-center gap-1 py-2 rounded bg-[#2962ff] text-white font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"><TrendingUp className="w-3.5 h-3.5" /><span>Buy / Long</span></button>
          <button type="button" disabled={paperLoading} onClick={() => void submitOrder("sell")} className="flex items-center justify-center gap-1 py-2 rounded bg-[#ef5350] text-white font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"><TrendingDown className="w-3.5 h-3.5" /><span>Sell / Short</span></button>
        </div>
      </div>

      <div className="flex-1 min-w-0 min-h-0 border border-[var(--tv-border)] rounded bg-[var(--tv-panel)] flex flex-col overflow-hidden">
        <div className="px-3 py-2 border-b border-[var(--tv-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--tv-bg)]/40">
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <div>
              <span className="text-[var(--tv-text-muted)] mr-1">Equity:</span>
              <span className="font-mono font-semibold text-[var(--tv-text)]">${formatPrice(summary.equity)}</span>
              <span className={`ml-1 font-mono ${summary.totalPct >= 0 ? upCls : downCls}`}>({summary.totalPct >= 0 ? "+" : ""}{summary.totalPct.toFixed(2)}%)</span>
            </div>
            <div><span className="text-[var(--tv-text-muted)] mr-1">Cash:</span><span className="font-mono">${formatPrice(summary.cash)}</span></div>
            <div><span className="text-[var(--tv-text-muted)] mr-1">Unrealized:</span><span className={`font-mono ${summary.unrealized >= 0 ? upCls : downCls}`}>{summary.unrealized >= 0 ? "+" : ""}${formatPrice(summary.unrealized)}</span></div>
            <div><span className="text-[var(--tv-text-muted)] mr-1">Realized:</span><span className={`font-mono ${summary.realized >= 0 ? upCls : downCls}`}>{summary.realized >= 0 ? "+" : ""}${formatPrice(summary.realized)}</span></div>
          </div>
          <button type="button" onClick={() => { if (window.confirm("Reset paper trading account to $100,000 and clear all positions and orders?")) void resetPaperAccount(100000); }} className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--tv-border)] hover:border-[#ef5350] hover:text-[#ef5350] text-[11px] cursor-pointer"><RotateCcw className="w-3 h-3" /><span>Reset Account</span></button>
        </div>

        <div className="px-2.5 pt-1.5 border-b border-[var(--tv-border)] flex items-center gap-1 text-[11px]">
          {([["positions", `Positions (${positions.length})`], ["orders", `Working Orders (${pendingOrders.length})`], ["history", `History (${filledHistory.length})`]] as const).map(([id, lbl]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`px-2.5 py-1.5 rounded-t cursor-pointer transition ${tab === id ? "bg-[var(--tv-bg)] text-[var(--tv-accent)] font-medium border border-b-0 border-[var(--tv-border)]" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}>{lbl}</button>
          ))}
        </div>

        <div className="flex-1 overflow-auto p-2">
          {tab === "positions" && (!positions.length ? (
            <div className="h-full flex items-center justify-center text-[var(--tv-text-muted)]">No open paper positions. Use the order ticket on the left or quick-trade buttons on the chart.</div>
          ) : (
            <div className="space-y-1.5">
              {positions.map((pos) => {
                const mark = quotes[pos.symbol]?.price ?? (pos.symbol === pane.symbol ? currentBarPrice : null) ?? pos.avg_price;
                const pnl = (mark - pos.avg_price) * (pos.side === "long" ? pos.qty : -pos.qty);
                const pnlPct = pos.avg_price > 0 ? (pnl / (pos.avg_price * pos.qty)) * 100 : 0;
                const ed = editSlTp[pos.symbol] ?? { sl: pos.stop_loss ? String(pos.stop_loss) : "", tp: pos.take_profit ? String(pos.take_profit) : "" };
                return (
                  <div key={pos.id} className="flex flex-wrap items-center justify-between gap-2 p-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[11px]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button type="button" onClick={() => setSymbol(pos.symbol)} className="font-bold text-[var(--tv-accent)] hover:underline cursor-pointer">{pos.symbol}</button>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${pos.side === "long" ? "bg-[#26a69a]/20 text-[#26a69a]" : "bg-[#ef5350]/20 text-[#ef5350]"}`}>{pos.side === "long" ? "Long" : "Short"} {pos.qty}</span>
                      <span className="font-mono text-[var(--tv-text-muted)]">Avg ${formatPrice(pos.avg_price)} → Mark ${formatPrice(mark)}</span>
                      <span className={`font-mono font-semibold ${pnl >= 0 ? upCls : downCls}`}>{pnl >= 0 ? "+" : ""}${formatPrice(pnl)} ({pnlPct >= 0 ? "+" : ""}{pnlPct.toFixed(2)}%)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(["sl", "tp"] as const).map((k) => (
                        <span key={k} className="inline-flex items-center gap-1">
                          <span className="text-[10px] text-[var(--tv-text-muted)]">{k.toUpperCase()}</span>
                          <input type="number" step="any" value={ed[k]} onChange={(e) => setEditSlTp((p) => ({ ...p, [pos.symbol]: { ...ed, [k]: e.target.value } }))} placeholder="-" className="w-16 px-1.5 py-0.5 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] font-mono outline-none" />
                        </span>
                      ))}
                      <button type="button" onClick={() => { const slV = ed.sl.trim() ? Number(ed.sl) : null, tpV = ed.tp.trim() ? Number(ed.tp) : null; void updatePaperPositionSlTp(pos.symbol, { stop_loss: slV, take_profit: tpV, clear_stop_loss: slV === null, clear_take_profit: tpV === null }); }} className="px-2 py-0.5 rounded border border-[var(--tv-border)] hover:border-[var(--tv-accent)] text-[var(--tv-accent)] cursor-pointer">Save SL/TP</button>
                      <button type="button" onClick={() => void closePaperPosition(pos.symbol, quotes[pos.symbol]?.price ?? (pos.symbol === pane.symbol && currentBarPrice ? currentBarPrice : undefined))} className="px-2 py-0.5 rounded bg-[#ef5350]/20 text-[#ef5350] hover:bg-[#ef5350] hover:text-white cursor-pointer">Close</button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

          {tab === "orders" && (!pendingOrders.length ? (
            <div className="h-full flex items-center justify-center text-[var(--tv-text-muted)]">No working limit orders</div>
          ) : (
            <div className="space-y-1">
              {pendingOrders.map((o) => (
                <div key={o.id} className="flex items-center justify-between px-2.5 py-1.5 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{o.symbol}</span>
                    <span className={o.side === "buy" ? upCls : downCls}>Limit {o.side === "buy" ? "Buy" : "Sell"} {o.qty}</span>
                    <span className="font-mono">@ ${formatPrice(o.limit_price)}</span>
                    {o.stop_loss && <span className="text-[10px] text-[#ef5350]">SL {o.stop_loss}</span>}
                    {o.take_profit && <span className="text-[10px] text-[#26a69a]">TP {o.take_profit}</span>}
                  </div>
                  <button type="button" onClick={() => void cancelPaperOrder(o.id)} className="flex items-center gap-0.5 px-2 py-0.5 rounded border border-[var(--tv-border)] hover:text-[#ef5350] cursor-pointer"><X className="w-3 h-3" /> Cancel</button>
                </div>
              ))}
            </div>
          ))}

          {tab === "history" && (!filledHistory.length ? (
            <div className="h-full flex items-center justify-center text-[var(--tv-text-muted)]">No order history yet</div>
          ) : (
            <div className="space-y-1">
              {filledHistory.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="text-[var(--tv-text-muted)] font-mono">{formatUnixTime(o.filled_at ?? o.created_at, timezone)}</span>
                    <span className="font-bold">{o.symbol}</span>
                    <span className={o.side === "buy" ? upCls : downCls}>{o.order_type === "limit" ? "Limit" : "Market"} {o.side === "buy" ? "Buy" : "Sell"} {o.qty}</span>
                    <span className="font-mono">{o.status === "cancelled" ? "Cancelled" : `Filled $${formatPrice(o.filled_price)}`}</span>
                  </div>
                  {typeof o.realized_pnl === "number" && (
                    <span className={`font-mono font-semibold ${o.realized_pnl >= 0 ? upCls : downCls}`}>Realized P&L {o.realized_pnl >= 0 ? "+" : ""}${formatPrice(o.realized_pnl)}</span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
