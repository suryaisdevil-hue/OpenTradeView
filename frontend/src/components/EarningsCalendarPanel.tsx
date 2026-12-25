import { CalendarDays, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import type { CalendarDayGroup } from "../types/market";

const BADGE_CLS: Record<"E" | "D" | "S", string> = {
  E: "bg-[#2962ff26] text-[#60a5fa] border-[#2962ff55]",
  D: "bg-[#26a69a26] text-[#26a69a] border-[#26a69a55]",
  S: "bg-[#f59e0b26] text-[#f59e0b] border-[#f59e0b55]",
};

export function EarningsCalendarPanel({ onSelectSymbol }: { onSelectSymbol?: () => void } = {}) {
  const setSymbol = useAppStore((s) => s.setSymbol);
  const [scope, setScope] = useState<"watchlist" | "core">("watchlist");
  const [typeFilter, setTypeFilter] = useState<"all" | "E" | "D" | "S">("all");
  const [days, setDays] = useState<CalendarDayGroup[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setDays((await api.getMarketCalendar(scope)).days); }
    catch { setDays([]); }
    finally { setLoading(false); }
  }, [scope]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() =>
    typeFilter === "all" ? days : days.map((d) => ({ date: d.date, events: d.events.filter((e) => e.event_type === typeFilter) })).filter((d) => d.events.length > 0),
  [days, typeFilter]);

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      <div className="p-2 border-b border-[var(--tv-border)] space-y-1.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex rounded border border-[var(--tv-border)] overflow-hidden">
            {([["watchlist", "Watchlist"], ["core", "Core Pool"]] as const).map(([id, lbl]) => (
              <button key={id} onClick={() => setScope(id)} className={`px-2 py-1 text-[11px] cursor-pointer ${scope === id ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}>{lbl}</button>
            ))}
          </div>
          <button onClick={() => void load()} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer" title="Refresh earnings & dividend calendar"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[var(--tv-accent)]" : ""}`} /></button>
        </div>
        <div className="flex items-center gap-1 text-[11px]">
          {([["all", "All"], ["E", "Earnings E"], ["D", "Dividend D"], ["S", "Split S"]] as const).map(([id, lbl]) => (
            <button key={id} onClick={() => setTypeFilter(id)} className={`px-2 py-0.5 rounded border cursor-pointer ${typeFilter === id ? "border-[var(--tv-accent)] bg-[#2962ff1f] text-[var(--tv-text)] font-medium" : "border-[var(--tv-border)] text-[var(--tv-text-muted)]"}`}>{lbl}</button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[var(--tv-border)]/50">
        {loading && !filtered.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">Loading earnings & dividend calendar...</div>
          : !filtered.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)]">No matching calendar events</div>
          : filtered.map((g) => (
            <div key={g.date} className="p-2 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--tv-text-muted)]"><CalendarDays className="w-3.5 h-3.5 text-[var(--tv-accent)]" /><span className="font-mono">{g.date}</span></div>
              <div className="space-y-1">
                {g.events.map((ev, idx) => (
                  <button key={`${ev.symbol}-${ev.event_type}-${idx}`} onClick={() => { setSymbol(ev.symbol); onSelectSymbol?.(); }} className="w-full text-left p-2 rounded border border-[var(--tv-border)]/80 bg-[var(--tv-bg)]/50 hover:bg-[var(--tv-panel-hover)] cursor-pointer transition">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--tv-text)]">{ev.symbol} <span className="font-normal text-[var(--tv-text-muted)]">{ev.name}</span></span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${BADGE_CLS[ev.event_type]}`}>{ev.event_type}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--tv-text)]">{ev.title}</div>
                    {ev.detail && <div className="text-[10px] text-[var(--tv-text-muted)] truncate">{ev.detail}</div>}
                  </button>
                ))}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
