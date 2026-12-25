import { ChevronRight, FastForward, Pause, Play, RotateCcw, SkipForward, TrendingDown, TrendingUp, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../store/useAppStore";
import { computeReplayStats } from "../utils/replayEngine";
import { formatPrice, formatUnixTime } from "../utils/time";

const SPEEDS: Array<1 | 2 | 5 | 10> = [1, 2, 5, 10];
const parseNum = (v: string) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : undefined; };

export function ReplayControlBar() {
  const {
    panes, timezone, replay, stepReplay, toggleReplayPlay, setReplaySpeed, setReplayCutoffIndex,
    exitReplay, replayPlaceOrder, replayClosePosition, resetReplayAccount,
  } = useAppStore(
    useShallow((s) => ({
      panes: s.panes, timezone: s.timezone, replay: s.replay, stepReplay: s.stepReplay,
      toggleReplayPlay: s.toggleReplayPlay, setReplaySpeed: s.setReplaySpeed,
      setReplayCutoffIndex: s.setReplayCutoffIndex, exitReplay: s.exitReplay,
      replayPlaceOrder: s.replayPlaceOrder, replayClosePosition: s.replayClosePosition,
      resetReplayAccount: s.resetReplayAccount,
    }))
  );

  const [qty, setQty] = useState("10");
  const [slPct, setSlPct] = useState("2");
  const [tpPct, setTpPct] = useState("4");
  const [showTrades, setShowTrades] = useState(false);
  const [mobileTradeOpen, setMobileTradeOpen] = useState(false);

  useEffect(() => {
    if (!replay.active || !replay.playing) return;
    const t = window.setInterval(stepReplay, Math.max(80, Math.round(1000 / replay.speed)));
    return () => window.clearInterval(t);
  }, [replay.active, replay.playing, replay.speed, stepReplay]);

  if (!replay.active && !replay.selectingCutPoint) return null;
  if (replay.selectingCutPoint) {
    return (
      <div className="shrink-0 min-h-10 px-3 py-1.5 border-t border-[var(--tv-accent)]/60 bg-[#2962ff18] flex items-center justify-between gap-2 text-xs z-30">
        <div className="flex items-center gap-2 text-[var(--tv-text)] min-w-0">
          <span className="w-2 h-2 rounded-full bg-[var(--tv-accent)] animate-pulse shrink-0" />
          <span className="truncate">Replay Cut Point: click any historical bar on the chart to start</span>
        </div>
        <button onClick={exitReplay} className="px-2.5 py-1 rounded border border-[var(--tv-border)] bg-[var(--tv-panel)] hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer shrink-0">Cancel</button>
      </div>
    );
  }

  const pane = panes.find((p) => p.id === replay.paneId);
  const totalBars = pane?.bars.length ?? 0;
  const cutoff = replay.cutoffIndex ?? 0;
  const currentBar = pane?.bars[cutoff] ?? null;
  const stats = computeReplayStats(replay.account, currentBar?.close ?? 0);
  const pos = replay.account.position;
  const pnlCls = (v: number) => (v >= 0 ? "text-[#26a69a]" : "text-[#ef5350]");

  return (
    <div className="shrink-0 border-t border-[var(--tv-border)] bg-[var(--tv-panel)] px-2.5 sm:px-3 py-2 space-y-2 z-30 text-xs max-h-[45dvh] overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
          <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-[var(--tv-accent)]/20 text-[var(--tv-accent)] font-semibold">Bar Replay ({pane?.symbol})</span>
          <button onClick={toggleReplayPlay} className="flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--tv-accent)] text-white hover:opacity-90 cursor-pointer" title={replay.playing ? "Pause replay" : "Play replay"}>
            {replay.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}<span>{replay.playing ? "Pause" : "Play"}</span>
          </button>
          <button onClick={stepReplay} disabled={cutoff >= totalBars - 1} className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] disabled:opacity-40 cursor-pointer" title="Step forward 1 bar">
            <SkipForward className="w-3.5 h-3.5" /><span>+1</span>
          </button>
          <div className="flex items-center bg-[var(--tv-bg)] rounded border border-[var(--tv-border)] p-0.5">
            <FastForward className="hidden sm:block w-3 h-3 text-[var(--tv-text-muted)] mx-1" />
            {SPEEDS.map((sp) => (
              <button key={sp} onClick={() => setReplaySpeed(sp)} className={`px-1.5 py-0.5 rounded text-[11px] cursor-pointer ${replay.speed === sp ? "bg-[var(--tv-accent)] text-white" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}>{sp}x</button>
            ))}
          </div>
          <input type="range" min={0} max={Math.max(0, totalBars - 1)} value={cutoff} onChange={(e) => setReplayCutoffIndex(Number(e.target.value))} className="w-24 sm:w-32 md:w-44 accent-[var(--tv-accent)] cursor-pointer" title="Scrub replay position" />
          <span className="font-mono text-[11px] text-[var(--tv-text-muted)]">{cutoff + 1}/{totalBars} · {currentBar ? formatUnixTime(currentBar.ts, timezone, true) : "--"}</span>
          <div className="flex md:hidden items-center gap-1 ml-auto">
            <button onClick={() => setMobileTradeOpen(!mobileTradeOpen)} className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${mobileTradeOpen ? "border-[var(--tv-accent)] text-[var(--tv-accent)] bg-[#2962ff1a]" : "border-[var(--tv-border)] text-[var(--tv-text)]"}`}>{mobileTradeOpen ? "Hide Trade" : "Trade"}</button>
            <button onClick={exitReplay} className="p-1 rounded border border-[var(--tv-border)] text-[#ef5350] cursor-pointer" title="Exit replay"><X className="w-3.5 h-3.5" /></button>
          </div>
        </div>

        <div className={`${mobileTradeOpen ? "flex" : "hidden"} md:flex flex-wrap items-center gap-1.5 w-full md:w-auto`}>
          {([["Qty", qty, setQty, "w-14", "1", "1"], ["SL%", slPct, setSlPct, "w-12", "0", "0.5"], ["TP%", tpPct, setTpPct, "w-12", "0", "0.5"]] as const).map(([lbl, val, setV, wCls, minV, step]) => (
            <label key={lbl} className="flex items-center gap-1 text-[11px] text-[var(--tv-text-muted)]">{lbl}
              <input type="number" min={minV} step={step} value={val} onChange={(e) => setV(e.target.value)} className={`${wCls} px-1.5 py-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-[var(--tv-text)] font-mono outline-none`} />
            </label>
          ))}
          <button onClick={() => replayPlaceOrder("long", parseNum(qty) ?? 10, parseNum(slPct), parseNum(tpPct))} className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#26a69a] text-white hover:opacity-90 cursor-pointer"><TrendingUp className="w-3.5 h-3.5" /><span>Long</span></button>
          <button onClick={() => replayPlaceOrder("short", parseNum(qty) ?? 10, parseNum(slPct), parseNum(tpPct))} className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#ef5350] text-white hover:opacity-90 cursor-pointer"><TrendingDown className="w-3.5 h-3.5" /><span>Short</span></button>
          {pos && <button onClick={replayClosePosition} className="px-2.5 py-1 rounded bg-[#f59e0b] text-black font-medium hover:opacity-90 cursor-pointer">Close ({pos.side === "long" ? "Long" : "Short"} {pos.qty})</button>}
          <button onClick={resetReplayAccount} className="p-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Reset replay equity to 100,000"><RotateCcw className="w-3.5 h-3.5" /></button>
          <button onClick={exitReplay} className="hidden md:flex items-center gap-1 px-2 py-1 rounded border border-[var(--tv-border)] hover:bg-[#ef5350]/20 hover:text-[#ef5350] cursor-pointer" title="Exit replay and return to live chart"><X className="w-3.5 h-3.5" /><span>Exit</span></button>
        </div>
      </div>

      <div className={`${mobileTradeOpen ? "flex" : "hidden"} md:flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--tv-border)]/60 text-[11px]`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>Equity: <strong className="font-mono">{stats.totalEquity.toFixed(2)}</strong></span>
          <span className={pnlCls(stats.totalReturnPct)}>Return: <strong className="font-mono">{stats.totalReturnPct >= 0 ? "+" : ""}{stats.totalReturnPct.toFixed(2)}%</strong></span>
          <span className={pnlCls(stats.unrealizedPnl)}>Open P&L: <strong className="font-mono">{stats.unrealizedPnl >= 0 ? "+" : ""}{stats.unrealizedPnl.toFixed(2)}</strong></span>
          <span className={pnlCls(stats.realizedPnl)}>Realized: <strong className="font-mono">{stats.realizedPnl >= 0 ? "+" : ""}{stats.realizedPnl.toFixed(2)}</strong></span>
          <span>Win Rate: <strong className="font-mono">{stats.winRate.toFixed(1)}%</strong> ({stats.totalTrades} trades)</span>
          <span>Profit Factor: <strong className="font-mono">{stats.profitFactor === Infinity ? "∞" : stats.profitFactor.toFixed(2)}</strong></span>
          <span>Max DD: <strong className="font-mono text-[#ef5350]">{stats.maxDrawdownPct.toFixed(2)}%</strong></span>
          {pos && (
            <span className="text-[var(--tv-accent)] font-mono">
              Position: {pos.side === "long" ? "Long" : "Short"} {pos.qty} @ {formatPrice(pos.entryPrice)}
              {pos.stopLoss ? ` · SL ${formatPrice(pos.stopLoss)}` : ""}{pos.takeProfit ? ` · TP ${formatPrice(pos.takeProfit)}` : ""}
            </span>
          )}
        </div>
        <button onClick={() => setShowTrades(!showTrades)} className="flex items-center gap-0.5 text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer">
          <span>Trades ({replay.account.trades.length})</span><ChevronRight className={`w-3 h-3 transition ${showTrades ? "rotate-90" : ""}`} />
        </button>
      </div>

      {showTrades && replay.account.trades.length > 0 && (
        <div className="max-h-28 overflow-y-auto border-t border-[var(--tv-border)]/50 pt-1">
          <table className="w-full text-[11px] font-mono">
            <thead><tr className="text-left text-[var(--tv-text-muted)]"><th className="py-0.5">Side</th><th className="py-0.5">Entry</th><th className="py-0.5">Exit</th><th className="py-0.5">Reason</th><th className="py-0.5 text-right">P&L</th></tr></thead>
            <tbody>
              {replay.account.trades.slice().reverse().map((tr) => (
                <tr key={tr.id} className="border-t border-[var(--tv-border)]/30">
                  <td className={tr.side === "long" ? "text-[#26a69a]" : "text-[#ef5350]"}>{tr.side === "long" ? "Long" : "Short"} ×{tr.qty}</td>
                  <td>{formatPrice(tr.entryPrice)}</td><td>{formatPrice(tr.exitPrice)}</td>
                  <td>{tr.reason === "tp" ? "TP" : tr.reason === "sl" ? "SL" : "Manual"}</td>
                  <td className={`text-right ${pnlCls(tr.pnl)}`}>{tr.pnl >= 0 ? "+" : ""}{tr.pnl.toFixed(2)} ({tr.pnlPct.toFixed(2)}%)</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
