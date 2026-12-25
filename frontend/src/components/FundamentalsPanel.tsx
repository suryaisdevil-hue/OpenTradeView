import { ExternalLink, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import type { FinancialPeriod } from "../types/market";
import { formatPrice, formatUnixTime } from "../utils/time";

type StatementTab = "income" | "balance" | "cashflow";

const STATEMENT_LABELS: Record<StatementTab, { title: string; pk: string; pl: string; sk: string; sl: string; fields: Array<[string, string]> }> = {
  income: { title: "Income", pk: "revenue", pl: "Revenue", sk: "net_income", sl: "Net Income", fields: [["revenue", "Revenue"], ["gross_profit", "Gross Profit"], ["operating_income", "Operating Income"], ["net_income", "Net Income"], ["eps", "Diluted EPS"]] },
  balance: { title: "Balance Sheet", pk: "total_assets", pl: "Total Assets", sk: "total_liabilities", sl: "Total Liabilities", fields: [["total_assets", "Total Assets"], ["total_liabilities", "Total Liabilities"], ["equity", "Shareholders' Equity"], ["cash", "Cash & Equiv."], ["total_debt", "Total Debt"]] },
  cashflow: { title: "Cash Flow", pk: "operating_cf", pl: "Operating CF", sk: "free_cf", sl: "Free CF", fields: [["operating_cf", "Operating CF"], ["investing_cf", "Investing CF"], ["financing_cf", "Financing CF"], ["free_cf", "Free Cash Flow"]] },
};

function fmtBig(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "--";
  const a = Math.abs(v), s = v < 0 ? "-" : "";
  return a >= 1e12 ? `${s}${(a / 1e12).toFixed(2)}T` : a >= 1e9 ? `${s}${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${s}${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${s}${(a / 1e3).toFixed(1)}K` : v.toFixed(2);
}

function StatementSvgChart({ periods, pk, sk, pl, sl }: { periods: FinancialPeriod[]; pk: string; sk: string; pl: string; sl: string }) {
  const slice = periods.slice(-5);
  if (!slice.length) return null;
  const maxV = Math.max(1, ...slice.flatMap((p) => [Math.abs(p.metrics[pk] ?? 0), Math.abs(p.metrics[sk] ?? 0)]));
  const W = 224, H = 88, PH = 62, GW = W / slice.length;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-end gap-3 text-[10px] text-[var(--tv-text-muted)]">
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#2962ff]" />{pl}</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#26a69a]" />{sl}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-22 overflow-visible">
        <line x1={0} y1={PH} x2={W} y2={PH} stroke="var(--tv-border)" strokeWidth={1} />
        {slice.map((p, i) => {
          const v1 = p.metrics[pk] ?? 0, v2 = p.metrics[sk] ?? 0;
          const h1 = Math.max(2, (Math.abs(v1) / maxV) * (PH - 6)), h2 = Math.max(2, (Math.abs(v2) / maxV) * (PH - 6));
          const cx = i * GW + GW / 2, bw = Math.min(12, Math.max(6, GW * 0.28));
          return (
            <g key={p.period}>
              <rect x={cx - bw - 1} y={PH - h1} width={bw} height={h1} rx={1.5} fill={v1 >= 0 ? "#2962ff" : "#ef5350"}><title>{`${p.period} ${pl}: ${fmtBig(v1)}`}</title></rect>
              <rect x={cx + 1} y={PH - h2} width={bw} height={h2} rx={1.5} fill={v2 >= 0 ? "#26a69a" : "#f59e0b"}><title>{`${p.period} ${sl}: ${fmtBig(v2)}`}</title></rect>
              <text x={cx} y={H - 4} textAnchor="middle" fontSize="8.5" fill="var(--tv-text-muted)">{p.period.length > 7 ? p.period.slice(2, 7) : p.period}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function FundamentalsPanel() {
  const pane = useActivePane();
  const { summary, fundamentals, fundamentalsPeriod, fundamentalsLoading, fundamentalsError, eventsBySymbol, timezone, setFundamentalsPeriod, loadFundamentals } = useAppStore(
    useShallow((s) => ({
      summary: s.summary, fundamentals: s.fundamentals, fundamentalsPeriod: s.fundamentalsPeriod,
      fundamentalsLoading: s.fundamentalsLoading, fundamentalsError: s.fundamentalsError,
      eventsBySymbol: s.eventsBySymbol, timezone: s.timezone,
      setFundamentalsPeriod: s.setFundamentalsPeriod, loadFundamentals: s.loadFundamentals,
    }))
  );

  const [stmtTab, setStmtTab] = useState<StatementTab>("income");
  const symbol = pane.symbol;
  const events = eventsBySymbol[symbol] ?? [];
  const activePeriods = stmtTab === "income" ? fundamentals?.income ?? [] : stmtTab === "balance" ? fundamentals?.balance ?? [] : fundamentals?.cashflow ?? [];
  const meta = STATEMENT_LABELS[stmtTab];
  const ratings = fundamentals?.ratings;
  const ratingTotal = ratings ? ratings.strong_buy + ratings.buy + ratings.hold + ratings.sell + ratings.strong_sell : 0;

  return (
    <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--tv-text)]">{symbol} Financials & Events</span>
        <div className="flex items-center gap-1">
          <div className="flex items-center bg-[var(--tv-bg)] rounded border border-[var(--tv-border)] p-0.5">
            {([["annual", "Annual"], ["quarterly", "Quarterly"]] as const).map(([p, lbl]) => (
              <button key={p} onClick={() => setFundamentalsPeriod(p)} className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${fundamentalsPeriod === p ? "bg-[var(--tv-accent)] text-white" : "text-[var(--tv-text-muted)]"}`}>{lbl}</button>
            ))}
          </div>
          <button onClick={() => void loadFundamentals(symbol, fundamentalsPeriod)} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer" title="Refresh financial data">
            <RefreshCw className={`w-3 h-3 ${fundamentalsLoading ? "animate-spin text-[var(--tv-accent)]" : ""}`} />
          </button>
        </div>
      </div>

      <div className="rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/50 p-2 grid grid-cols-2 gap-1.5 text-[11px]">
        {[
          ["Trailing P/E", summary?.pe_ratio ? summary.pe_ratio.toFixed(2) : "--"],
          ["Forward P/E", summary?.forward_pe ? summary.forward_pe.toFixed(2) : "--"],
          ["Div Yield", summary?.dividend_yield ? `${(summary.dividend_yield * 100).toFixed(2)}%` : "--"],
          ["Beta", summary?.beta ? summary.beta.toFixed(2) : "--"],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between"><span className="text-[var(--tv-text-muted)]">{k}</span><span className="font-mono">{v}</span></div>
        ))}
      </div>

      {fundamentalsError && <div className="p-2 rounded bg-[#ef5350]/10 text-[#ef5350] text-[11px]">{fundamentalsError}</div>}

      <div className="rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/40 p-2 space-y-2">
        <div className="flex items-center gap-1 border-b border-[var(--tv-border)] pb-1.5">
          {(["income", "balance", "cashflow"] as StatementTab[]).map((t) => (
            <button key={t} onClick={() => setStmtTab(t)} className={`flex-1 py-1 rounded text-[10px] cursor-pointer transition ${stmtTab === t ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)]"}`}>{STATEMENT_LABELS[t].title}</button>
          ))}
        </div>
        {fundamentalsLoading && !fundamentals ? (
          <div className="py-4 text-center text-[11px] text-[var(--tv-text-muted)]">Loading financial statements...</div>
        ) : !activePeriods.length ? (
          <div className="py-3 text-center text-[11px] text-[var(--tv-text-muted)]">No public {meta.title} data available for this symbol</div>
        ) : (
          <>
            <StatementSvgChart periods={activePeriods} pk={meta.pk} sk={meta.sk} pl={meta.pl} sl={meta.sl} />
            <div className="overflow-x-auto">
              <table className="w-full text-[10px] font-mono">
                <thead>
                  <tr className="text-[var(--tv-text-muted)] border-b border-[var(--tv-border)]">
                    <th className="text-left py-1 font-sans">Line Item</th>
                    {activePeriods.slice(-3).map((p) => <th key={p.period} className="text-right py-1">{p.period.slice(2, 7)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {meta.fields.map(([k, lbl]) => (
                    <tr key={k} className="border-b border-[var(--tv-border)]/30">
                      <td className="py-1 font-sans text-[var(--tv-text-muted)]">{lbl}</td>
                      {activePeriods.slice(-3).map((p) => (
                        <td key={`${p.period}-${k}`} className="text-right py-1">
                          {k === "eps" ? (p.metrics[k] !== null && p.metrics[k] !== undefined ? p.metrics[k]!.toFixed(2) : "--") : fmtBig(p.metrics[k])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {ratings && (ratingTotal > 0 || ratings.target_mean !== null) && (
        <div className="rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/40 p-2 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[11px]">Analyst Ratings</span>
            {ratings.recommendation && <span className="px-1.5 py-0.5 rounded bg-[var(--tv-accent)]/20 text-[var(--tv-accent)] text-[10px] uppercase">{ratings.recommendation.replace("_", " ")}</span>}
          </div>
          {ratingTotal > 0 && (
            <>
              <div className="h-2 w-full rounded overflow-hidden flex bg-[var(--tv-bg)]">
                {[{ v: ratings.strong_buy, c: "#16a34a" }, { v: ratings.buy, c: "#26a69a" }, { v: ratings.hold, c: "#f59e0b" }, { v: ratings.sell, c: "#f97316" }, { v: ratings.strong_sell, c: "#ef5350" }].map((seg, i) =>
                  seg.v > 0 ? <div key={i} style={{ width: `${(seg.v / ratingTotal) * 100}%`, backgroundColor: seg.c }} /> : null
                )}
              </div>
              <div className="flex justify-between text-[10px] text-[var(--tv-text-muted)] font-mono">
                <span>Strong Buy {ratings.strong_buy}</span><span>Buy {ratings.buy}</span><span>Hold {ratings.hold}</span><span>Sell {ratings.sell + ratings.strong_sell}</span>
              </div>
            </>
          )}
          {ratings.target_mean !== null && (
            <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[var(--tv-border)]/40 text-[10px]">
              <div><div className="text-[var(--tv-text-muted)]">Low Target</div><div className="font-mono">{formatPrice(ratings.target_low)}</div></div>
              <div className="text-center"><div className="text-[var(--tv-text-muted)]">Avg Target</div><div className="font-mono text-[var(--tv-accent)] font-semibold">{formatPrice(ratings.target_mean)}</div></div>
              <div className="text-right"><div className="text-[var(--tv-text-muted)]">High Target</div><div className="font-mono">{formatPrice(ratings.target_high)}</div></div>
            </div>
          )}
        </div>
      )}

      {events.length > 0 && (
        <div className="rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/40 p-2 space-y-1.5">
          <div className="font-semibold text-[11px]">Recent Corporate Events (E/D/S)</div>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {events.slice(-8).reverse().map((ev, idx) => (
              <div key={`${ev.ts}-${ev.event_type}-${idx}`} className="flex items-start justify-between gap-2 text-[10px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`px-1 rounded font-bold shrink-0 ${ev.event_type === "E" ? "bg-[#3b82f6]/20 text-[#3b82f6]" : ev.event_type === "D" ? "bg-[#26a69a]/20 text-[#26a69a]" : "bg-[#f59e0b]/20 text-[#f59e0b]"}`}>{ev.event_type}</span>
                  <span className="truncate text-[var(--tv-text)]" title={ev.detail}>{ev.title}</span>
                </div>
                <span className="font-mono text-[var(--tv-text-muted)] shrink-0">{ev.date}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/40 p-2 space-y-1.5">
        <div className="font-semibold text-[11px]">Related News</div>
        {!fundamentals || !fundamentals.news.length ? (
          <div className="text-[11px] text-[var(--tv-text-muted)] py-2">No recent related news</div>
        ) : (
          <div className="space-y-2">
            {fundamentals.news.slice(0, 8).map((n, idx) => (
              <a key={`${n.published_at}-${idx}`} href={n.link || "#"} target="_blank" rel="noreferrer" className="block group rounded p-1 -mx-1 hover:bg-[var(--tv-panel-hover)] transition">
                <div className="flex items-start justify-between gap-1 text-[11px] text-[var(--tv-text)] group-hover:text-[var(--tv-accent)] leading-snug">
                  <span className="line-clamp-2">{n.title}</span>{n.link && <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 opacity-60" />}
                </div>
                <div className="flex items-center justify-between text-[10px] text-[var(--tv-text-muted)] mt-0.5">
                  <span className="truncate">{n.publisher || "Yahoo Finance"}</span>
                  <span>{n.published_at ? formatUnixTime(n.published_at, timezone, true) : ""}</span>
                </div>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
