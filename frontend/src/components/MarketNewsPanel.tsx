import { ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { api } from "../services/api";
import { useActivePane, useAppStore } from "../store/useAppStore";
import type { AggregatedNewsItem } from "../types/market";
import { formatUnixTime } from "../utils/time";

export function MarketNewsPanel({ onSelectSymbol }: { onSelectSymbol?: () => void } = {}) {
  const pane = useActivePane();
  const { timezone, setSymbol } = useAppStore(useShallow((s) => ({ timezone: s.timezone, setSymbol: s.setSymbol })));
  const [scope, setScope] = useState<"watchlist" | "symbol">("watchlist");
  const [items, setItems] = useState<AggregatedNewsItem[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems((await api.getMarketNews(scope, pane.symbol)).items); }
    catch { setItems([]); }
    finally { setLoading(false); }
  }, [scope, pane.symbol]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      <div className="p-2 border-b border-[var(--tv-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex rounded border border-[var(--tv-border)] overflow-hidden">
          {([["watchlist", "Watchlist"], ["symbol", `${pane.symbol} News`]] as const).map(([id, lbl]) => (
            <button key={id} onClick={() => setScope(id)} className={`px-2 py-1 text-[11px] cursor-pointer ${scope === id ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}>{lbl}</button>
          ))}
        </div>
        <button onClick={() => void load()} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer" title="Refresh news feed"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[var(--tv-accent)]" : ""}`} /></button>
      </div>
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--tv-border)]/50">
        {loading && !items.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">Loading market news...</div>
          : !items.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">No recent news available</div>
          : items.map((item, idx) => (
            <div key={`${item.symbol}-${idx}`} className="p-2.5 hover:bg-[var(--tv-panel-hover)]/60 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <button onClick={() => { setSymbol(item.symbol); onSelectSymbol?.(); }} className="px-1.5 py-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-semibold text-[var(--tv-accent)] cursor-pointer">{item.symbol}</button>
                <span className="text-[var(--tv-text-muted)] truncate">{item.publisher || "Yahoo Finance"} · {item.published_at ? formatUnixTime(item.published_at, timezone, true) : "--"}</span>
              </div>
              <a href={item.link || "#"} target="_blank" rel="noreferrer" className="block font-medium text-[var(--tv-text)] hover:text-[var(--tv-accent)] leading-snug">
                <span>{item.title}</span>{item.link && <ExternalLink className="inline w-3 h-3 ml-1 opacity-60" />}
              </a>
              {item.summary && <p className="text-[11px] text-[var(--tv-text-muted)] line-clamp-2">{item.summary}</p>}
            </div>
          ))}
      </div>
    </div>
  );
}
