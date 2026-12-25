import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import { computeIndicatorOutputs } from "../utils/extendedIndicators";
import { calcATR, calcBollinger, calcEMA, calcKDJ, calcMACD, calcRSI, calcSMA, calcVWAP, toHeikinAshi } from "../utils/indicators";
import { formatBarVolume, formatPrice, formatUnixTime } from "../utils/time";

const SESSION_LABELS: Record<string, string> = {
  overnight: "Overnight", pre: "Pre-Market", regular: "Regular", post: "After-Hours",
  maintenance: "Maintenance", closed: "Closed", "24x7": "24/7", futures: "Futures Cont.",
};
const MA_C = ["#f59e0b", "#38bdf8", "#a855f7", "#ef5350"];
const EMA_C = ["#22c55e", "#f97316", "#06b6d4"];

function findAtTs(pts: Array<{ time: number; value: number }>, ts: number): number | null {
  for (let i = pts.length - 1; i >= 0; i--) {
    if (pts[i].time === ts) return pts[i].value;
    if (pts[i].time < ts) break;
  }
  return null;
}

export function DataWindowPanel() {
  const pane = useActivePane();
  const { activeHoverTs, timezone, colorScheme, mountedScripts } = useAppStore(
    useShallow((s) => ({ activeHoverTs: s.activeHoverTs, timezone: s.timezone, colorScheme: s.colorScheme, mountedScripts: s.mountedScripts }))
  );

  const sourceBars = useMemo(() => (pane.chartStyle === "heikin_ashi" ? toHeikinAshi(pane.bars) : pane.bars), [pane.bars, pane.chartStyle]);
  const targetBar = useMemo(() => (activeHoverTs !== null ? sourceBars.find((b) => b.ts === activeHoverTs) : null) ?? sourceBars[sourceBars.length - 1] ?? null, [sourceBars, activeHoverTs]);

  const indicatorRows = useMemo(() => {
    if (!targetBar || !sourceBars.length) return [];
    const ts = targetBar.ts, rows: Array<{ label: string; value: string; color?: string }> = [];
    for (const ind of pane.indicators) {
      if (!ind.visible) continue;
      if (ind.kind === "MA") [ind.params.p1 || 5, ind.params.p2 || 10, ind.params.p3 || 20, ind.params.p4 || 60].forEach((p, i) => rows.push({ label: `MA(${p})`, value: formatPrice(findAtTs(calcSMA(sourceBars, p), ts)), color: MA_C[i % 4] }));
      else if (ind.kind === "EMA") [ind.params.p1 || 12, ind.params.p2 || 26, ind.params.p3 || 200].forEach((p, i) => rows.push({ label: `EMA(${p})`, value: formatPrice(findAtTs(calcEMA(sourceBars, p), ts)), color: EMA_C[i % 3] }));
      else if (ind.kind === "BOLL") {
        const b = calcBollinger(sourceBars, ind.params.period || 20, ind.params.mult || 2);
        rows.push({ label: "BOLL Upper", value: formatPrice(findAtTs(b.upper, ts)), color: "#ec4899" }, { label: "BOLL Middle", value: formatPrice(findAtTs(b.middle, ts)), color: "#f59e0b" }, { label: "BOLL Lower", value: formatPrice(findAtTs(b.lower, ts)), color: "#38bdf8" });
      } else if (ind.kind === "VWAP") rows.push({ label: "VWAP", value: formatPrice(findAtTs(calcVWAP(sourceBars), ts)), color: "#eab308" });
      else if (ind.kind === "MACD") {
        const m = calcMACD(sourceBars, ind.params.fast || 12, ind.params.slow || 26, ind.params.signal || 9);
        const f = (pts: typeof m.dif) => { const v = findAtTs(pts, ts); return v === null ? "--" : v.toFixed(3); };
        rows.push({ label: "MACD DIF", value: f(m.dif), color: "#38bdf8" }, { label: "MACD DEA", value: f(m.dea), color: "#f59e0b" }, { label: "MACD HIST", value: f(m.hist), color: "#26a69a" });
      } else if (ind.kind === "RSI") {
        const v = findAtTs(calcRSI(sourceBars, ind.params.period || 14), ts);
        rows.push({ label: `RSI(${ind.params.period || 14})`, value: v === null ? "--" : v.toFixed(2), color: "#a855f7" });
      } else if (ind.kind === "KDJ") {
        const k = calcKDJ(sourceBars, ind.params.n || 9, ind.params.m1 || 3, ind.params.m2 || 3);
        const f = (pts: typeof k.k) => { const v = findAtTs(pts, ts); return v === null ? "--" : v.toFixed(2); };
        rows.push({ label: "KDJ K", value: f(k.k), color: "#38bdf8" }, { label: "KDJ D", value: f(k.d), color: "#f59e0b" }, { label: "KDJ J", value: f(k.j), color: "#ec4899" });
      } else if (ind.kind === "ATR") {
        const v = findAtTs(calcATR(sourceBars, ind.params.period || 14), ts);
        rows.push({ label: `ATR(${ind.params.period || 14})`, value: v === null ? "--" : v.toFixed(3), color: "#06b6d4" });
      } else {
        for (const out of computeIndicatorOutputs(ind, sourceBars)) {
          const v = findAtTs(out.data, ts);
          rows.push({ label: out.label, value: v === null ? "--" : formatPrice(v), color: out.color });
        }
      }
    }
    return rows;
  }, [pane.indicators, sourceBars, targetBar]);

  const scriptGroups = useMemo(() => !targetBar ? [] : mountedScripts.filter((s) => s.visible && s.plots.length).map((s) => ({
    id: s.id, name: s.shortTitle || s.name,
    plots: s.plots.map((pl) => {
      const hit = pl.data.find((p) => p.time === targetBar.ts);
      return { title: pl.title, color: pl.color, display: pl.display, value: hit && hit.value !== null && Number.isFinite(hit.value) ? formatPrice(hit.value) : "--" };
    }),
  })), [mountedScripts, targetBar]);

  if (!targetBar) return <div className="flex-1 flex items-center justify-center p-4 text-xs text-[var(--tv-text-muted)]">No bar data yet. Waiting for chart to load...</div>;

  const diff = targetBar.close - targetBar.open, pct = targetBar.open > 0 ? (diff / targetBar.open) * 100 : 0;
  const valCls = (diff >= 0) === (colorScheme === "intl") ? "text-[#26a69a]" : "text-[#ef5350]";

  return (
    <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-xs" data-testid="data-window-panel">
      <div className="rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/60 p-2 space-y-1.5">
        <div className="flex items-center justify-between pb-1 border-b border-[var(--tv-border)]/70">
          <span className="font-semibold text-[var(--tv-text)]">{pane.symbol} · {pane.interval}</span>
          <span className="px-1.5 py-0.5 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] text-[10px] text-[var(--tv-text-muted)]">{SESSION_LABELS[targetBar.session] || targetBar.session}</span>
        </div>
        {[
          ["Time", formatUnixTime(targetBar.ts, timezone, true), "text-[var(--tv-text)]"],
          ["Open", formatPrice(targetBar.open), valCls], ["High", formatPrice(targetBar.high), valCls],
          ["Low", formatPrice(targetBar.low), valCls], ["Close", formatPrice(targetBar.close), valCls],
          ["Change", `${diff >= 0 ? "+" : ""}${diff.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`, valCls],
          ["Volume", formatBarVolume(targetBar), "text-[var(--tv-text)]"],
        ].map(([k, v, cls]) => (
          <div key={k} className="flex items-center justify-between py-0.5"><span className="text-[var(--tv-text-muted)]">{k}</span><span className={`font-mono ${cls}`}>{v}</span></div>
        ))}
      </div>

      <div>
        <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--tv-text-muted)]">Indicators ({indicatorRows.length})</div>
        {!indicatorRows.length ? <div className="px-2 py-2.5 text-[11px] text-[var(--tv-text-muted)] border border-dashed border-[var(--tv-border)] rounded">No visible built-in indicator values</div> : (
          <div className="rounded border border-[var(--tv-border)] divide-y divide-[var(--tv-border)]/40 bg-[var(--tv-bg)]/40">
            {indicatorRows.map((r) => (
              <div key={r.label} className="px-2.5 py-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--tv-text-muted)] truncate">{r.color && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: r.color }} />}<span className="truncate">{r.label}</span></span>
                <span className="font-mono text-[var(--tv-text)] shrink-0">{r.value}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {scriptGroups.length > 0 && (
        <div className="space-y-2">
          <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--tv-text-muted)]">Pine Script Plots ({scriptGroups.length})</div>
          {scriptGroups.map((sg) => (
            <div key={sg.id} className="rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/40">
              <div className="px-2.5 py-1 border-b border-[var(--tv-border)]/70 font-semibold text-[11px] text-[var(--tv-text)] truncate">{sg.name}</div>
              <div className="divide-y divide-[var(--tv-border)]/40">
                {sg.plots.map((pl, idx) => (
                  <div key={`${pl.title}-${idx}`} className="px-2.5 py-1 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] text-[var(--tv-text-muted)] truncate">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: pl.color || "#2962ff" }} />
                      <span className="truncate">{pl.title}</span>
                      {pl.display === "data_window" && <span className="text-[9px] px-1 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)]">DW</span>}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--tv-text)] shrink-0">{pl.value}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
