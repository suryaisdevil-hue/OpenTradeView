import { Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { api } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import type { SearchResult } from "../types/market";
import { isImeConfirmEvent, pickSearchEnterSymbol } from "../utils/symbolSearch";

const MARKET_FILTERS = [
  { id: "all", label: "All" }, { id: "us_equity", label: "US Stocks / ETF" },
  { id: "futures", label: "Futures / Metals" }, { id: "forex", label: "Forex" }, { id: "crypto", label: "Crypto" },
];

export function SymbolSearchModal() {
  const { searchModalOpen, setSearchModalOpen, setSymbol, addToWatchlist } = useAppStore(
    useShallow((s) => ({
      searchModalOpen: s.searchModalOpen, setSearchModalOpen: s.setSearchModalOpen,
      setSymbol: s.setSymbol, addToWatchlist: s.addToWatchlist,
    }))
  );
  const [query, setQuery] = useState("");
  const [resolvedQuery, setResolvedQuery] = useState("");
  const [isComposing, setIsComposing] = useState(false);
  const [filter, setFilter] = useState("all");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const composingRef = useRef(false);
  const lastCompositionEndAtRef = useRef(0);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!searchModalOpen || isComposing) return;
    const trimmed = query.trim();
    const reqSeq = ++requestSeqRef.current;
    let active = true;
    const t = window.setTimeout(async () => {
      setLoading(true);
      try {
        const r = await api.searchSymbols(trimmed);
        if (active && reqSeq === requestSeqRef.current) {
          setResults(r);
          setResolvedQuery(trimmed);
        }
      } catch {
        if (active && reqSeq === requestSeqRef.current) {
          setResults([]);
          setResolvedQuery(trimmed);
        }
      } finally {
        if (active && reqSeq === requestSeqRef.current) setLoading(false);
      }
    }, 180);
    return () => { active = false; window.clearTimeout(t); };
  }, [query, searchModalOpen, isComposing]);

  if (!searchModalOpen) return null;
  const filtered = filter === "all" ? results : results.filter((r) => r.market_type === filter);

  const handleEnter = async () => {
    const picked = pickSearchEnterSymbol(query, resolvedQuery, filtered);
    if (picked) {
      setSymbol(picked);
      setSearchModalOpen(false);
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) return;
    const reqSeq = ++requestSeqRef.current;
    setLoading(true);
    try {
      const fresh = await api.searchSymbols(trimmed);
      if (reqSeq !== requestSeqRef.current) return;
      setResults(fresh);
      setResolvedQuery(trimmed);
      const freshFiltered = filter === "all" ? fresh : fresh.filter((r) => r.market_type === filter);
      const freshPicked = pickSearchEnterSymbol(trimmed, trimmed, freshFiltered);
      if (freshPicked) {
        setSymbol(freshPicked);
        setSearchModalOpen(false);
      }
    } catch {
      if (reqSeq === requestSeqRef.current) {
        setResults([]);
        setResolvedQuery(trimmed);
      }
    } finally {
      if (reqSeq === requestSeqRef.current) setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-2 pt-4 sm:p-4 sm:pt-20 bg-black/60 backdrop-blur-[1px]" onClick={() => setSearchModalOpen(false)}>
      <div className="w-full max-w-xl max-h-[85dvh] flex flex-col rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center px-3 py-2.5 border-b border-[var(--tv-border)] gap-2 shrink-0">
          <Search className="w-4 h-4 text-[var(--tv-text-muted)] shrink-0" />
          <input
            autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
            onCompositionStart={() => { composingRef.current = true; setIsComposing(true); }}
            onCompositionEnd={() => { composingRef.current = false; lastCompositionEndAtRef.current = Date.now(); setIsComposing(false); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") { setSearchModalOpen(false); return; }
              if (e.key === "Enter") {
                if (isImeConfirmEvent(e, composingRef.current, lastCompositionEndAtRef.current)) return;
                e.preventDefault();
                void handleEnter();
              }
            }}
            placeholder="Search US stocks, futures (GC=F), forex (EURUSD=X), or OKX spot/perp (BTC-USDT, BTC-USDT-SWAP)..."
            className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-[var(--tv-text)] outline-none placeholder:text-[var(--tv-text-muted)]"
          />
          <button onClick={() => setSearchModalOpen(false)} aria-label="Close search" className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer shrink-0"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex items-center gap-1 px-3 py-1.5 border-b border-[var(--tv-border)] text-xs overflow-x-auto no-scrollbar whitespace-nowrap shrink-0">
          {MARKET_FILTERS.map((f) => (
            <button key={f.id} onClick={() => setFilter(f.id)} className={`px-2.5 py-1 rounded shrink-0 cursor-pointer transition ${filter === f.id ? "bg-[var(--tv-accent)] text-white" : "text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)]"}`}>{f.label}</button>
          ))}
        </div>
        <div className="flex-1 min-h-0 max-h-[60dvh] sm:max-h-80 overflow-y-auto divide-y divide-[var(--tv-border)]/40">
          {loading && <div className="p-4 text-xs text-center text-[var(--tv-text-muted)]">Searching Yahoo / OKX market data...</div>}
          {!loading && !filtered.length && <div className="p-6 text-xs text-center text-[var(--tv-text-muted)]">No matching symbols found</div>}
          {filtered.map((item) => (
            <div key={item.symbol} onClick={() => { setSymbol(item.symbol); setSearchModalOpen(false); }} className="px-3 py-2 flex items-center justify-between hover:bg-[var(--tv-panel-hover)] cursor-pointer">
              <div className="min-w-0"><div className="text-xs font-semibold text-[var(--tv-text)]">{item.symbol}</div><div className="text-[11px] text-[var(--tv-text-muted)] truncate">{item.name}</div></div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--tv-bg)] text-[var(--tv-text-muted)] border border-[var(--tv-border)]">
                  {item.exchange === "OKX" ? (item.quote_type === "SWAP" ? "OKX Perp" : "OKX Spot") : (item.exchange || item.quote_type || item.market_type)}
                </span>
                <button onClick={(e) => { e.stopPropagation(); void addToWatchlist(item.symbol, item.name); }} className="p-1 rounded hover:bg-[var(--tv-accent)] hover:text-white text-[var(--tv-text-muted)] cursor-pointer" title="Add to Watchlist"><Plus className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
