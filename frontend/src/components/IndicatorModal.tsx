import {
  Activity, BarChart2, Check, Code2, Eye, EyeOff, Plus, Search, Sparkles, Star, Trash2, TrendingUp,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import { lsGetJson, lsSet } from "../store/storage";
import type { IndicatorKind } from "../types/market";
import { INDICATOR_CATALOG, type IndicatorTag } from "../utils/indicatorCatalog";
import { ModalShell } from "./ui/Primitives";

type NavSection = "scripts" | "technical" | "pattern" | "volume_fund" | "active";
const FAV_KEY = "openview_fav_indicators_v1";

const TAG_FILTERS: Array<{ id: "all" | IndicatorTag; label: string }> = [
  { id: "all", label: "All" },
  { id: "indicator", label: "Indicators" },
  { id: "trend", label: "Trend" },
  { id: "oscillator", label: "Oscillators" },
  { id: "volatility", label: "Volatility" },
  { id: "volume", label: "Volume" },
  { id: "pattern", label: "Patterns" },
];

export function IndicatorModal() {
  const pane = useActivePane();
  const {
    indicatorModalOpen, setIndicatorModalOpen, addIndicator, toggleIndicator, updateIndicatorParams, removeIndicator,
    scripts, mountedScripts, mountScript, unmountScript, setPineImportModalOpen, setBottomDrawer, setActiveScriptId,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      indicatorModalOpen: s.indicatorModalOpen, setIndicatorModalOpen: s.setIndicatorModalOpen,
      addIndicator: s.addIndicator, toggleIndicator: s.toggleIndicator,
      updateIndicatorParams: s.updateIndicatorParams, removeIndicator: s.removeIndicator,
      scripts: s.scripts, mountedScripts: s.mountedScripts, mountScript: s.mountScript, unmountScript: s.unmountScript,
      setPineImportModalOpen: s.setPineImportModalOpen, setBottomDrawer: s.setBottomDrawer,
      setActiveScriptId: s.setActiveScriptId, showToast: s.showToast,
    }))
  );

  const [section, setSection] = useState<NavSection>("technical");
  const [tag, setTag] = useState<"all" | IndicatorTag>("all");
  const [query, setQuery] = useState("");
  const [favKinds, setFavKinds] = useState<IndicatorKind[]>(() => lsGetJson<IndicatorKind[]>(FAV_KEY, []));

  const enabledKinds = useMemo(() => new Set(pane.indicators.filter((i) => i.visible).map((i) => i.kind)), [pane.indicators]);
  const mountedScriptIds = useMemo(() => new Set(mountedScripts.map((m) => m.scriptId ?? m.id)), [mountedScripts]);

  const toggleFav = (kind: IndicatorKind) => {
    setFavKinds((prev) => {
      const next = prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind];
      lsSet(FAV_KEY, next);
      return next;
    });
  };

  const filteredIndicators = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INDICATOR_CATALOG.filter((it) => {
      if (!q && (section === "technical" || section === "pattern" || section === "volume_fund") && it.category !== section) return false;
      if (tag !== "all" && !it.tags.includes(tag)) return false;
      if (!q) return true;
      return (
        it.enName.toLowerCase().includes(q)
        || it.name.toLowerCase().includes(q)
        || it.kind.toLowerCase().includes(q)
        || it.desc.toLowerCase().includes(q)
      );
    }).sort((a, b) => Number(favKinds.includes(b.kind)) - Number(favKinds.includes(a.kind)));
  }, [section, tag, query, favKinds]);

  const filteredScripts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scripts.filter((sc) => !q || sc.name.toLowerCase().includes(q) || sc.engine.toLowerCase().includes(q));
  }, [scripts, query]);

  if (!indicatorModalOpen) return null;

  const navItems: Array<{ group: string; items: Array<{ id: NavSection; label: string; icon: typeof Activity; badge?: number }> }> = [
    {
      group: "Personal",
      items: [
        { id: "scripts", label: "My Scripts", icon: Code2, badge: scripts.length },
        { id: "active", label: "Active", icon: TrendingUp, badge: pane.indicators.length },
      ],
    },
    {
      group: "Built-in",
      items: [
        { id: "technical", label: "Technicals", icon: Activity },
        { id: "pattern", label: "Patterns", icon: Sparkles },
        { id: "volume_fund", label: "Volume & Flow", icon: BarChart2 },
      ],
    },
  ];

  return (
    <ModalShell onClose={() => setIndicatorModalOpen(false)} maxWidth="max-w-4xl" title="Indicators, Metrics & Strategies">
      <div className="px-4 py-2.5 border-b border-[var(--tv-border)] bg-[var(--tv-bg)]/40">
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--tv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search built-in indicators, patterns, or scripts (e.g. RSI / ALMA / Supertrend / Ichimoku)..."
            autoFocus
            className="w-full pl-9 pr-3 py-1.5 rounded-md bg-[var(--tv-bg)] border border-[var(--tv-border)] text-xs text-[var(--tv-text)] outline-none focus:border-[var(--tv-accent)]"
          />
        </div>
      </div>

      <div className="flex flex-col md:flex-row h-[62vh] min-h-[380px]">
        <aside className="w-full md:w-48 shrink-0 border-b md:border-b-0 md:border-r border-[var(--tv-border)] p-2 space-y-3 overflow-x-auto md:overflow-y-auto flex md:block gap-2">
          {navItems.map((grp) => (
            <div key={grp.group} className="space-y-0.5 shrink-0">
              <div className="hidden md:block px-2.5 py-1 text-[10px] font-semibold text-[var(--tv-text-muted)] uppercase tracking-wider">{grp.group}</div>
              <div className="flex md:block gap-1">
                {grp.items.map((it) => {
                  const Icon = it.icon, active = section === it.id;
                  return (
                    <button
                      key={it.id}
                      onClick={() => setSection(it.id)}
                      className={`w-auto md:w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition whitespace-nowrap ${active ? "bg-[#2962ff24] text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)]"}`}
                    >
                      <span className="flex items-center gap-2"><Icon className="w-3.5 h-3.5 shrink-0" /><span>{it.label}</span></span>
                      {it.badge !== undefined && <span className="px-1.5 rounded-full bg-[var(--tv-bg)] text-[10px] font-mono text-[var(--tv-text-muted)]">{it.badge}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {section !== "active" && section !== "scripts" && (
            <div className="px-4 py-2 border-b border-[var(--tv-border)]/70 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {TAG_FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setTag(f.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer transition whitespace-nowrap ${tag === f.id ? "bg-[var(--tv-text)] text-[var(--tv-bg)] font-semibold" : "bg-[var(--tv-bg)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}
                >
                  {f.label}
                </button>
              ))}
              <span className="ml-auto text-[10px] text-[var(--tv-text-muted)] shrink-0">{filteredIndicators.length} items</span>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {section === "active" && (
              <>
                {!pane.indicators.length && <div className="text-xs text-[var(--tv-text-muted)] py-12 text-center">No built-in indicators enabled on this chart</div>}
                {pane.indicators.map((ind) => (
                  <div key={ind.id} className="p-2.5 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/50 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--tv-text)]">{ind.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] text-[var(--tv-text-muted)]">{ind.pane === "main" ? "Main" : "Pane"}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button onClick={() => toggleIndicator(ind.id)} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer" title={ind.visible ? "Hide" : "Show"}>{ind.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}</button>
                        <button onClick={() => removeIndicator(ind.id)} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[#ef5350] cursor-pointer" title="Remove indicator"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                    {Object.keys(ind.params).length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(ind.params).map(([k, v]) => (
                          <label key={k} className="flex items-center gap-1 text-[11px] text-[var(--tv-text-muted)]">
                            <span>{k}:</span>
                            <input
                              type="number"
                              min={0.005}
                              step="any"
                              value={v}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (Number.isFinite(n) && n > 0) updateIndicatorParams(ind.id, { [k]: n });
                              }}
                              className="w-16 px-1.5 py-0.5 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] text-[var(--tv-text)] outline-none"
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}

            {section === "scripts" && (
              <>
                <div className="flex items-center justify-between px-1 pb-2 border-b border-[var(--tv-border)]/60">
                  <span className="text-[11px] text-[var(--tv-text-muted)]">Saved Pine / Python Scripts ({filteredScripts.length})</span>
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => { setIndicatorModalOpen(false); setPineImportModalOpen(true); }} className="px-2 py-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] text-[11px] cursor-pointer">Import .pine</button>
                    <button onClick={() => { setIndicatorModalOpen(false); setBottomDrawer(true, "pine"); }} className="px-2 py-1 rounded bg-[var(--tv-accent)] text-white text-[11px] cursor-pointer">Open Pine Editor</button>
                  </div>
                </div>
                {!filteredScripts.length && <div className="text-xs text-[var(--tv-text-muted)] py-10 text-center">No matching scripts. Import or create one above.</div>}
                {filteredScripts.map((sc) => {
                  const isMounted = mountedScriptIds.has(sc.id);
                  return (
                    <div key={sc.id} className="flex items-center justify-between px-3 py-2 rounded hover:bg-[var(--tv-panel-hover)] border border-transparent hover:border-[var(--tv-border)] transition">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-[var(--tv-text)] truncate">{sc.name}</span>
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-[var(--tv-bg)] border border-[var(--tv-border)] text-[var(--tv-text-muted)]">{sc.engine}</span>
                        </div>
                        {sc.source_url && <div className="text-[10px] text-[var(--tv-text-muted)] truncate max-w-md">{sc.source_url}</div>}
                      </div>
                      {sc.engine === "pine" ? (
                        <button
                          onClick={() => { if (isMounted) void unmountScript(sc.id); else void mountScript(sc.id); }}
                          className={`px-2.5 py-1 rounded text-[11px] cursor-pointer shrink-0 ${isMounted ? "bg-[#26a69a]/20 text-[#26a69a] border border-[#26a69a]/40" : "bg-[var(--tv-accent)] text-white"}`}
                        >
                          {isMounted ? "Mounted (Remove)" : "Add to Chart"}
                        </button>
                      ) : (
                        <button onClick={() => { setActiveScriptId(sc.id); setIndicatorModalOpen(false); setBottomDrawer(true, "backtest"); }} className="px-2.5 py-1 rounded border border-[var(--tv-border)] text-[11px] cursor-pointer">Backtest</button>
                      )}
                    </div>
                  );
                })}
              </>
            )}

            {section !== "active" && section !== "scripts" && (
              <>
                {!filteredIndicators.length && <div className="text-xs text-[var(--tv-text-muted)] py-10 text-center">No matching indicators found</div>}
                {filteredIndicators.map((it) => {
                  const isAdded = enabledKinds.has(it.kind), isFav = favKinds.includes(it.kind);
                  const paramSummary = Object.values(it.params).join(", ");
                  return (
                    <div key={it.kind} className="group flex items-center justify-between gap-2 px-3 py-2 rounded hover:bg-[var(--tv-panel-hover)] transition">
                      <button
                        onClick={() => { addIndicator(it.kind); showToast(`Added to chart: ${it.enName}`); }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-[var(--tv-text)] truncate">{it.enName}</span>
                          {it.name.toLowerCase() !== it.enName.toLowerCase() && <span className="text-[11px] text-[var(--tv-text-muted)] truncate">{it.name}</span>}
                          {paramSummary && <span className="text-[10px] font-mono text-[var(--tv-text-muted)]/80">({paramSummary})</span>}
                          <span className="text-[10px] px-1 rounded bg-[var(--tv-bg)] text-[var(--tv-text-muted)]">{it.pane === "main" ? "Main" : "Pane"}</span>
                        </div>
                        <div className="text-[11px] text-[var(--tv-text-muted)] truncate">{it.desc}</div>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => toggleFav(it.kind)} aria-label={`Favorite ${it.enName}`} title={isFav ? "Unfavorite" : "Pin to favorites"} className={`p-1 rounded cursor-pointer ${isFav ? "text-[#f59e0b]" : "opacity-40 group-hover:opacity-100 text-[var(--tv-text-muted)] hover:text-[#f59e0b]"}`}><Star className={`w-3.5 h-3.5 ${isFav ? "fill-current" : ""}`} /></button>
                        <button onClick={() => { addIndicator(it.kind); showToast(`Added to chart: ${it.enName}`); }} title={isAdded ? "Added to chart" : "Add to chart"} className={`p-1 rounded cursor-pointer ${isAdded ? "text-[#26a69a] bg-[#26a69a]/15" : "text-[var(--tv-accent)] hover:bg-[#2962ff22]"}`}>{isAdded ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}</button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
