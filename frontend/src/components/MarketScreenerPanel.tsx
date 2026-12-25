import { ArrowDown, ArrowUp, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { api } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import type { ScreenerRow, SignalScannerItem } from "../types/market";
import { formatPrice } from "../utils/time";

const fmtCap = (v: number | null) => (!v ? "--" : v >= 1e12 ? `${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : `${(v / 1e6).toFixed(0)}M`);

export function MarketScreenerPanel({ onSelectSymbol }: { onSelectSymbol?: () => void } = {}) {
  const { colorScheme, setSymbol } = useAppStore(useShallow((s) => ({ colorScheme: s.colorScheme, setSymbol: s.setSymbol })));
  const [mode, setMode] = useState<"screener" | "signals">("screener");
  const [pool, setPool] = useState<"sp_core" | "watchlist" | "all">("sp_core");
  const [sort, setSort] = useState("change_percent");
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const [rsiFilter, setRsiFilter] = useState<"all" | "overbought" | "oversold">("all");
  const [sector, setSector] = useState("all");
  const [keyword, setKeyword] = useState("");
  const [items, setItems] = useState<ScreenerRow[]>([]);
  const [sigGrade, setSigGrade] = useState<"all" | "A" | "B" | "C">("all");
  const [sigSide, setSigSide] = useState<"all" | "left" | "right">("all");
  const [signalItems, setSignalItems] = useState<SignalScannerItem[]>([]);
  const [signalVix, setSignalVix] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      if (mode === "screener") {
        setItems((await api.getMarketScreener({ pool, sort, order, q: keyword.trim(), sector, rsi_filter: rsiFilter })).items);
      } else {
        const res = await api.getSignalScanner({ pool, grade: sigGrade, side: sigSide, q: keyword.trim(), refresh: forceRefresh });
        setSignalItems(res.items);
        setSignalVix(res.vix);
      }
    } catch {
      if (mode === "screener") setItems([]);
      else setSignalItems([]);
    } finally {
      setLoading(false);
    }
  }, [mode, pool, sort, order, keyword, sector, rsiFilter, sigGrade, sigSide]);

  useEffect(() => { void load(false); }, [load]);
  const sectors = useMemo(() => ["all", ...Array.from(new Set(items.map((i) => i.sector).filter(Boolean)))], [items]);
  const upCls = colorScheme === "intl" ? "text-[#26a69a]" : "text-[#ef5350]";
  const downCls = colorScheme === "intl" ? "text-[#ef5350]" : "text-[#26a69a]";

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs" data-testid="market-screener-panel">
      <div className="p-2 border-b border-[var(--tv-border)] space-y-1.5 shrink-0">
        <div className="flex rounded border border-[var(--tv-border)] overflow-hidden text-[11px]">
          <button
            type="button"
            onClick={() => setMode("screener")}
            className={`flex-1 py-1 cursor-pointer ${mode === "screener" ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}
          >
            Screener
          </button>
          <button
            type="button"
            data-testid="screener-signals-tab"
            onClick={() => setMode("signals")}
            className={`flex-1 py-1 cursor-pointer ${mode === "signals" ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}
          >
            A/B/C Dip Signals
          </button>
        </div>

        <div className="flex items-center justify-between gap-1">
          <div className="flex rounded border border-[var(--tv-border)] overflow-hidden text-[11px]">
            {([["sp_core", "Core"], ["watchlist", "Watchlist"], ["all", "All"]] as const).map(([id, lbl]) => (
              <button key={id} onClick={() => { setSector("all"); setPool(id); }} className={`px-2 py-1 cursor-pointer ${pool === id ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}>{lbl}</button>
            ))}
          </div>
          <button onClick={() => void load(true)} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer" title="Refresh screener data"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[var(--tv-accent)]" : ""}`} /></button>
        </div>

        <div className="flex items-center gap-1">
          <div className="relative flex-1">
            <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--tv-text-muted)]" />
            <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Filter symbol / name..." className="w-full pl-6 pr-2 py-1 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[11px] text-[var(--tv-text)] outline-none focus:border-[var(--tv-accent)]" />
          </div>
          {mode === "screener" ? (
            <select value={sector} onChange={(e) => setSector(e.target.value)} className="px-1.5 py-1 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[11px] text-[var(--tv-text)]">
              {sectors.map((s) => <option key={s} value={s}>{s === "all" ? "All Sectors" : s}</option>)}
            </select>
          ) : (
            <span className="px-2 py-1 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] font-mono text-[10px] text-[var(--tv-text-muted)] shrink-0">
              VIX {signalVix !== null ? signalVix.toFixed(1) : "--"}
            </span>
          )}
        </div>

        {mode === "screener" ? (
          <div className="flex items-center justify-between gap-1 text-[11px]">
            <div className="flex items-center gap-1">
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Screener sort field" className="px-1.5 py-0.5 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]">
                <option value="change_percent">Chg %</option><option value="amplitude_pct">Range %</option><option value="market_cap">Market Cap</option>
                <option value="dollar_volume">Dollar Vol</option><option value="pe_ratio">P/E Ratio</option><option value="rsi14">RSI(14)</option>
              </select>
              <button onClick={() => setOrder((o) => (o === "desc" ? "asc" : "desc"))} className="p-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer" title={order === "desc" ? "Descending" : "Ascending"}>
                {order === "desc" ? <ArrowDown className="w-3 h-3" /> : <ArrowUp className="w-3 h-3" />}
              </button>
            </div>
            <select value={rsiFilter} onChange={(e) => setRsiFilter(e.target.value as "all" | "overbought" | "oversold")} aria-label="RSI filter" className="px-1.5 py-0.5 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]">
              <option value="all">RSI All</option><option value="overbought">Overbought (≥70)</option><option value="oversold">Oversold (≤30)</option>
            </select>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-1 text-[10px]">
            <div className="flex rounded border border-[var(--tv-border)] overflow-hidden">
              {(["all", "A", "B", "C"] as const).map((g) => (
                <button key={g} onClick={() => setSigGrade(g)} className={`px-2 py-0.5 cursor-pointer ${sigGrade === g ? "bg-[var(--tv-accent)] text-white font-semibold" : "text-[var(--tv-text-muted)]"}`}>
                  {g === "all" ? "All" : `${g}`}
                </button>
              ))}
            </div>
            <div className="flex rounded border border-[var(--tv-border)] overflow-hidden">
              {([["all", "Both"], ["left", "Left Dip"], ["right", "Right Trend"]] as const).map(([sd, lbl]) => (
                <button key={sd} onClick={() => setSigSide(sd)} className={`px-1.5 py-0.5 cursor-pointer ${sigSide === sd ? "bg-[#0ea5e9] text-white font-semibold" : "text-[var(--tv-text-muted)]"}`}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[var(--tv-border)]/40">
        {mode === "screener" ? (
          loading && !items.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">Scanning market quotes...</div>
            : !items.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">No matching symbols</div>
            : items.map((row) => {
              const pct = row.change_percent ?? null, isUp = (pct ?? 0) >= 0;
              return (
                <button key={row.symbol} onClick={() => { setSymbol(row.symbol); onSelectSymbol?.(); }} className="w-full text-left px-2.5 py-2 hover:bg-[var(--tv-panel-hover)] cursor-pointer transition flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5"><span className="font-semibold text-[var(--tv-text)]">{row.symbol}</span><span className="text-[9px] px-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-[var(--tv-text-muted)]">{row.sector}</span></div>
                    <div className="text-[10px] text-[var(--tv-text-muted)] truncate">MCap {fmtCap(row.market_cap)}{row.pe_ratio ? ` · PE ${row.pe_ratio.toFixed(1)}` : ""}{row.rsi14 !== null ? ` · RSI ${row.rsi14.toFixed(1)}` : ""}</div>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <div className="text-[var(--tv-text)]">{formatPrice(row.price)}</div>
                    <div className={`text-[10px] ${pct === null ? "text-[var(--tv-text-muted)]" : isUp ? upCls : downCls}`}>{pct === null ? "--" : `${isUp ? "+" : ""}${pct.toFixed(2)}%`}</div>
                  </div>
                </button>
              );
            })
        ) : (
          loading && !signalItems.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">Scanning MA / VCP / RS pullback signals...</div>
            : !signalItems.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">No US equities match A/B/C signals under current filters</div>
            : signalItems.map((sig) => {
              const pct = sig.change_percent ?? null, isUp = (pct ?? 0) >= 0;
              const gradeCls = sig.grade === "A" ? "bg-[#22c55e]/20 text-[#22c55e] border-[#22c55e]/40" : sig.grade === "B" ? "bg-[#f59e0b]/20 text-[#f59e0b] border-[#f59e0b]/40" : "bg-[#38bdf8]/20 text-[#38bdf8] border-[#38bdf8]/40";
              return (
                <button key={sig.symbol} data-testid={`scanner-signal-${sig.symbol}`} onClick={() => { setSymbol(sig.symbol); onSelectSymbol?.(); }} className="w-full text-left px-2.5 py-2 hover:bg-[var(--tv-panel-hover)] cursor-pointer transition space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${gradeCls}`}>{sig.grade}</span>
                      <span className="font-semibold text-[var(--tv-text)]">{sig.symbol}</span>
                      <span className="text-[10px] text-[var(--tv-text-muted)] truncate">{sig.tag}</span>
                    </div>
                    <div className="text-right shrink-0 font-mono">
                      <span className="text-[var(--tv-text)]">{formatPrice(sig.price)}</span>
                      {pct !== null && <span className={`ml-1.5 text-[10px] ${isUp ? upCls : downCls}`}>{isUp ? "+" : ""}{pct.toFixed(2)}%</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {sig.reasons.map((r, i) => (
                      <span key={i} className="px-1.5 py-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)]/70 text-[9px] text-[var(--tv-text-muted)]">{r}</span>
                    ))}
                    {sig.rs_vs_spy_20d !== null && (
                      <span className={`px-1.5 py-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)]/70 text-[9px] font-mono ${sig.rs_vs_spy_20d >= 0 ? upCls : downCls}`}>
                        RS20 {sig.rs_vs_spy_20d >= 0 ? "+" : ""}{sig.rs_vs_spy_20d.toFixed(1)}%
                      </span>
                    )}
                  </div>
                </button>
              );
            })
        )}
      </div>
    </div>
  );
}
