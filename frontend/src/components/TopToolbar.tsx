import {
  Activity, AlignEndHorizontal, AreaChart, ArrowUpDown, BarChart3, Bell, Bookmark, Bot, Calendar, Camera,
  CandlestickChart, ChevronDown, CirclePlus, FileCode2, GitCommitHorizontal, Grid3x3, Layers, LayoutGrid,
  Map as MapIcon, Maximize, Minimize, Moon, Redo2, RefreshCw, Rewind, Save, Search, Settings, SlidersHorizontal,
  Star, Sun, Trash2, TrendingUp, Undo2, X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import type { ChartStyle, Interval, SplitMode, TimezoneMode } from "../types/market";
import { formatPrice } from "../utils/time";

export const ALL_INTERVALS: Array<{ value: Interval; label: string; group: string }> = [
  { value: "1m", label: "1m", group: "Minutes" }, { value: "2m", label: "2m", group: "Minutes" },
  { value: "3m", label: "3m", group: "Minutes" }, { value: "5m", label: "5m", group: "Minutes" },
  { value: "10m", label: "10m", group: "Minutes" }, { value: "15m", label: "15m", group: "Minutes" },
  { value: "30m", label: "30m", group: "Minutes" }, { value: "1h", label: "1h", group: "Hours" },
  { value: "2h", label: "2h", group: "Hours" }, { value: "4h", label: "4h", group: "Hours" },
  { value: "6h", label: "6h", group: "Hours" }, { value: "12h", label: "12h", group: "Hours" },
  { value: "1d", label: "1D", group: "D / W / M" }, { value: "1wk", label: "1W", group: "D / W / M" },
  { value: "1mo", label: "1M", group: "D / W / M" },
];
const CHART_STYLE_GROUPS: Array<Array<{ value: ChartStyle; label: string; badge?: string }>> = [
  [
    { value: "bars", label: "Bars" },
    { value: "candles", label: "Candles" },
    { value: "hollow", label: "Hollow Candles" },
    { value: "volume_candles", label: "Volume Candles" },
  ],
  [
    { value: "line", label: "Line" },
    { value: "line_markers", label: "Line with Markers" },
    { value: "step_line", label: "Step Line" },
  ],
  [
    { value: "area", label: "Area" },
    { value: "hlc_area", label: "HLC Area" },
    { value: "baseline", label: "Baseline" },
  ],
  [
    { value: "columns", label: "Columns" },
    { value: "high_low", label: "High-Low" },
  ],
  [
    { value: "volume_footprint", label: "Volume Footprint" },
    { value: "tpo", label: "TPO" },
    { value: "session_vp", label: "Session Volume Profile" },
  ],
  [
    { value: "heikin_ashi", label: "Heikin Ashi" },
    { value: "renko", label: "Renko" },
    { value: "line_break", label: "Line Break" },
    { value: "kagi", label: "Kagi" },
    { value: "point_figure", label: "Point & Figure" },
    { value: "range_bars", label: "Range" },
  ],
];
const CHART_STYLES = CHART_STYLE_GROUPS.flat();

function StyleIcon({ style }: { style: ChartStyle }) {
  if (style === "area" || style === "hlc_area") return <AreaChart className="w-3.5 h-3.5 shrink-0" />;
  if (style === "line" || style === "step_line") return <TrendingUp className="w-3.5 h-3.5 shrink-0" />;
  if (style === "line_markers") return <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" />;
  if (style === "baseline" || style === "kagi") return <Activity className="w-3.5 h-3.5 shrink-0" />;
  if (style === "columns" || style === "high_low" || style === "bars") return <BarChart3 className="w-3.5 h-3.5 shrink-0" />;
  if (style === "volume_footprint" || style === "tpo" || style === "session_vp") return <AlignEndHorizontal className="w-3.5 h-3.5 shrink-0" />;
  if (style === "point_figure" || style === "renko") return <Grid3x3 className="w-3.5 h-3.5 shrink-0" />;
  return <CandlestickChart className="w-3.5 h-3.5 shrink-0" />;
}
const SPLIT_PRESETS: Array<{ mode: SplitMode; label: string }> = [
  { mode: "1", label: "Single" }, { mode: "2h", label: "2 Side" }, { mode: "2v", label: "2 Stack" },
  { mode: "3", label: "1L / 2R" }, { mode: "4", label: "4 Grid" }, { mode: "6", label: "6 Grid" }, { mode: "8", label: "8 Grid" },
];
const SYNC_ITEMS = [["symbol", "Sync Symbol"], ["interval", "Sync Interval"], ["crosshair", "Sync Crosshair"], ["timeRange", "Sync Time Range"]] as const;

export function TopToolbar() {
  const pane = useActivePane();
  const activeQuote = useAppStore((s) => s.quotes[pane.symbol]);
  const {
    splitMode, syncOptions, layoutId, layoutName, savedLayouts, layoutToast, showSessionHighlight, timezone,
    theme, colorScheme, showEventMarkers, replay, alerts, drawingUndoStack, drawingRedoStack, favoriteIntervals,
    compareSymbols, indicatorTemplates, bottomDrawerOpen, bottomTab, marketOverviewOpen, heatmapFullscreen, quantFullscreen, quantRunningCount,
    setInterval, setMarketOverviewOpen, setHeatmapFullscreen, setQuantFullscreen, toggleFavoriteInterval, setSessionMode, toggleSessionHighlight,
    toggleEventMarkers, startReplaySelection, exitReplay, openAlertCreator, undoDrawing, redoDrawing,
    setChartStyle, setTimezone, toggleTheme, toggleColorScheme, setSearchModalOpen, setIndicatorModalOpen,
    setPineImportModalOpen, setChartSettingsModalOpen, setCompareModalOpen, setBottomDrawer, loadPaneData,
    setSplitMode, setSyncOption, saveCurrentLayout, applyLayoutById, deleteLayoutById,
    saveIndicatorTemplate, applyIndicatorTemplate, deleteIndicatorTemplate, requestChartScreenshot,
  } = useAppStore(
    useShallow((s) => ({
      splitMode: s.splitMode, syncOptions: s.syncOptions, layoutId: s.layoutId, layoutName: s.layoutName,
      savedLayouts: s.savedLayouts, layoutToast: s.layoutToast, showSessionHighlight: s.showSessionHighlight,
      timezone: s.timezone, theme: s.theme, colorScheme: s.colorScheme, showEventMarkers: s.showEventMarkers,
      replay: s.replay, alerts: s.alerts, drawingUndoStack: s.drawingUndoStack, drawingRedoStack: s.drawingRedoStack,
      favoriteIntervals: s.favoriteIntervals, compareSymbols: s.compareSymbols, indicatorTemplates: s.indicatorTemplates,
      bottomDrawerOpen: s.bottomDrawerOpen, bottomTab: s.bottomTab, marketOverviewOpen: s.marketOverviewOpen, heatmapFullscreen: s.heatmapFullscreen,
      quantFullscreen: s.quantFullscreen, quantRunningCount: s.quantRunningCount,
      setInterval: s.setInterval, setMarketOverviewOpen: s.setMarketOverviewOpen, setHeatmapFullscreen: s.setHeatmapFullscreen, setQuantFullscreen: s.setQuantFullscreen, toggleFavoriteInterval: s.toggleFavoriteInterval,
      setSessionMode: s.setSessionMode, toggleSessionHighlight: s.toggleSessionHighlight, toggleEventMarkers: s.toggleEventMarkers,
      startReplaySelection: s.startReplaySelection, exitReplay: s.exitReplay, openAlertCreator: s.openAlertCreator,
      undoDrawing: s.undoDrawing, redoDrawing: s.redoDrawing, setChartStyle: s.setChartStyle, setTimezone: s.setTimezone,
      toggleTheme: s.toggleTheme, toggleColorScheme: s.toggleColorScheme, setSearchModalOpen: s.setSearchModalOpen,
      setIndicatorModalOpen: s.setIndicatorModalOpen, setPineImportModalOpen: s.setPineImportModalOpen,
      setChartSettingsModalOpen: s.setChartSettingsModalOpen, setCompareModalOpen: s.setCompareModalOpen,
      setBottomDrawer: s.setBottomDrawer, loadPaneData: s.loadPaneData, setSplitMode: s.setSplitMode,
      setSyncOption: s.setSyncOption, saveCurrentLayout: s.saveCurrentLayout, applyLayoutById: s.applyLayoutById,
      deleteLayoutById: s.deleteLayoutById, saveIndicatorTemplate: s.saveIndicatorTemplate,
      applyIndicatorTemplate: s.applyIndicatorTemplate, deleteIndicatorTemplate: s.deleteIndicatorTemplate,
      requestChartScreenshot: s.requestChartScreenshot,
    }))
  );

  const [openMenu, setOpenMenu] = useState<null | "interval" | "chartStyle" | "template" | "split" | "layout" | "camera">(null);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [newLayoutName, setNewLayoutName] = useState("");
  const [newTemplateName, setNewTemplateName] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = async () => {
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); }
    catch { /* ignore */ }
  };

  const { symbol, interval, sessionMode, chartStyle, barsLoading, marketType, bars } = pane;
  const displayPrice = activeQuote?.price ?? bars[bars.length - 1]?.close ?? null;
  const pct = activeQuote?.change_percent ?? null;
  const isUp = (pct ?? 0) >= 0;
  const activeAlertsCount = alerts.filter((a) => a.status === "active").length;
  const upCls = colorScheme === "intl" ? "text-[#26a69a]" : "text-[#ef5350]";
  const downCls = colorScheme === "intl" ? "text-[#ef5350]" : "text-[#26a69a]";
  const isPaperOpen = bottomDrawerOpen && bottomTab === "paper";
  const visibleIntervals = ALL_INTERVALS.filter((i) => favoriteIntervals.includes(i.value) || i.value === interval);

  const toggleReplay = () => (replay.active || replay.selectingCutPoint ? exitReplay() : startReplaySelection());

  const renderSplitSync = (mobile = false) => (
    <div className={mobile ? "space-y-2 border-t border-[var(--tv-border)] pt-3" : "space-y-3"}>
      <div>
        <div className="text-[11px] font-semibold text-[var(--tv-text-muted)] mb-1.5">{mobile ? "Multi-Chart Layout & Sync" : "Split Layout"}</div>
        <div className={`grid grid-cols-4 ${mobile ? "gap-1.5" : "gap-1"}`}>
          {SPLIT_PRESETS.map((p) => (
            <button key={p.mode} onClick={() => setSplitMode(p.mode)} className={`${mobile ? "py-2" : "py-1.5"} rounded text-[11px] border cursor-pointer ${splitMode === p.mode ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)]" : "border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)]"}`}>{p.label}</button>
          ))}
        </div>
      </div>
      <div className={mobile ? "grid grid-cols-2 gap-1.5 pt-1" : "border-t border-[var(--tv-border)] pt-2 space-y-1.5"}>
        {!mobile && <div className="text-[11px] font-semibold text-[var(--tv-text-muted)]">Sync in Layout</div>}
        {SYNC_ITEMS.map(([k, label]) => (
          <label key={k} className={`flex items-center justify-between cursor-pointer ${mobile ? "px-2.5 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]" : "py-0.5"}`}>
            <span>{label}</span>
            <input type="checkbox" checked={syncOptions[k]} onChange={(e) => setSyncOption(k, e.target.checked)} className="accent-[var(--tv-accent)]" />
          </label>
        ))}
      </div>
    </div>
  );

  const renderLayoutMgr = (mobile = false) => (
    <div className={mobile ? "space-y-2 border-t border-[var(--tv-border)] pt-3" : "space-y-2.5"}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[var(--tv-text-muted)]">{mobile ? `Workspace Layouts (Active: ${layoutName})` : "Workspace Layouts"}</span>
        <button onClick={() => { void saveCurrentLayout(); if (!mobile) setOpenMenu(null); }} className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--tv-accent)] text-white text-[11px] cursor-pointer"><Save className="w-3 h-3" /> Save</button>
      </div>
      <div className="flex gap-1">
        <input value={newLayoutName} onChange={(e) => setNewLayoutName(e.target.value)} placeholder="New layout name..." className="flex-1 px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-xs outline-none focus:border-[var(--tv-accent)]" />
        <button onClick={() => { const c = newLayoutName.trim(); if (!c) return; setNewLayoutName(""); void saveCurrentLayout(`layout-${Date.now()}`, c); }} className="px-2 py-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer">Save As</button>
      </div>
      <div className={mobile ? "space-y-1" : "max-h-40 overflow-y-auto space-y-1 border-t border-[var(--tv-border)] pt-2"}>
        {savedLayouts.map((ly) => (
          <div key={ly.id} className={`flex items-center justify-between px-2 py-1 rounded ${ly.id === layoutId ? "bg-[#2962ff24] text-[var(--tv-accent)]" : "hover:bg-[var(--tv-panel-hover)]"}`}>
            <button onClick={() => { setOpenMenu(null); setMobileSettingsOpen(false); void applyLayoutById(ly.id); }} className="flex-1 text-left truncate cursor-pointer">{ly.name} ({ly.config.splitMode})</button>
            {ly.id !== "default" && <button onClick={() => void deleteLayoutById(ly.id)} aria-label="Delete layout" className="p-0.5 text-[var(--tv-text-muted)] hover:text-[#ef5350] cursor-pointer" title="Delete layout"><Trash2 className="w-3 h-3" /></button>}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <>
      {openMenu && <div className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)} />}

      <header className="hidden lg:flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--tv-border)] bg-[var(--tv-panel)] px-2 text-xs select-none relative z-40">
        <div className="flex items-center gap-0.5 min-w-0">
          <button onClick={() => setSearchModalOpen(true)} className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[var(--tv-panel-hover)] font-semibold text-sm text-[var(--tv-text)] cursor-pointer shrink-0" title="Switch symbol (shortcut / or ⌘K)">
            <Search className="w-3.5 h-3.5 text-[var(--tv-accent)]" /><span>{symbol}</span>
          </button>
          <button onClick={() => setCompareModalOpen(true)} className={`relative p-1 rounded hover:bg-[var(--tv-panel-hover)] cursor-pointer shrink-0 ${compareSymbols.length > 0 ? "text-[var(--tv-accent)]" : "text-[var(--tv-text-muted)]"}`} title="Compare or Add Symbol (+)" aria-label="Compare or Add Symbol">
            <CirclePlus className="w-4 h-4" />
            {compareSymbols.length > 0 && <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[var(--tv-accent)] text-white text-[9px] flex items-center justify-center">{compareSymbols.length}</span>}
          </button>
          <div className="h-4 w-px bg-[var(--tv-border)] mx-0.5 shrink-0" />

          <div className="relative flex items-center gap-0.5 shrink-0">
            {visibleIntervals.map((it) => (
              <button key={it.value} onClick={() => setInterval(it.value)} className={`px-1.5 py-1 rounded cursor-pointer transition whitespace-nowrap ${interval === it.value ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)] hover:text-[var(--tv-text)]"}`}>{it.label}</button>
            ))}
            <button onClick={() => setOpenMenu(openMenu === "interval" ? null : "interval")} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="All intervals & favorites" aria-label="All intervals"><ChevronDown className="w-3.5 h-3.5" /></button>
            {openMenu === "interval" && (
              <div className="absolute left-0 top-9 w-64 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl p-2 z-50 space-y-2">
                {(["Minutes", "Hours", "D / W / M"] as const).map((grp) => (
                  <div key={grp} className="space-y-1">
                    <div className="px-1 text-[10px] font-semibold text-[var(--tv-text-muted)]">{grp}</div>
                    <div className="grid grid-cols-3 gap-1">
                      {ALL_INTERVALS.filter((i) => i.group === grp).map((it) => {
                        const isFav = favoriteIntervals.includes(it.value);
                        return (
                          <div key={it.value} className={`flex items-center justify-between px-1.5 py-1 rounded border text-[11px] ${interval === it.value ? "border-[var(--tv-accent)] bg-[#2962ff24] text-[var(--tv-accent)] font-medium" : "border-[var(--tv-border)]/70 bg-[var(--tv-bg)] hover:border-[var(--tv-accent)]"}`}>
                            <button onClick={() => { setInterval(it.value); setOpenMenu(null); }} className="flex-1 text-left cursor-pointer">{it.label}</button>
                            <button onClick={(e) => { e.stopPropagation(); toggleFavoriteInterval(it.value); }} title={isFav ? "Remove from toolbar" : "Pin to toolbar"} className={`p-0.5 cursor-pointer ${isFav ? "text-[#f59e0b]" : "text-[var(--tv-text-muted)]/40 hover:text-[#f59e0b]"}`}><Star className={`w-2.5 h-2.5 ${isFav ? "fill-current" : ""}`} /></button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="h-4 w-px bg-[var(--tv-border)] mx-0.5 shrink-0" />
          <div className="relative shrink-0">
            <button onClick={() => setOpenMenu(openMenu === "chartStyle" ? null : "chartStyle")} className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer whitespace-nowrap" title="Select chart style (21 types)" aria-label="Chart style">
              <StyleIcon style={chartStyle} />
              <span className="hidden xl:inline text-[11px]">{CHART_STYLES.find((s) => s.value === chartStyle)?.label ?? "Candles"}</span>
              <ChevronDown className="w-3 h-3 text-[var(--tv-text-muted)]" />
            </button>
            {openMenu === "chartStyle" && (
              <div className="absolute left-0 top-9 w-56 max-h-[calc(100vh-56px)] overflow-y-auto rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl py-1 z-50">
                {CHART_STYLE_GROUPS.map((grp, gIdx) => (
                  <div key={gIdx} className={gIdx > 0 ? "mt-0.5 pt-0.5 border-t border-[var(--tv-border)]/70" : ""}>
                    {grp.map((st) => (
                      <button
                        key={st.value}
                        onClick={() => { setChartStyle(st.value); setOpenMenu(null); }}
                        className={`w-full flex items-center gap-2.5 px-3 py-1 text-xs text-left cursor-pointer transition ${chartStyle === st.value ? "bg-[#2962ff26] text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)]"}`}
                      >
                        <StyleIcon style={st.value} />
                        <span className="truncate">{st.label}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button onClick={() => setIndicatorModalOpen(true)} className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer shrink-0 whitespace-nowrap"><Activity className="w-3.5 h-3.5 text-[var(--tv-accent)]" /><span>Indicators</span></button>
          <div className="relative shrink-0">
            <button onClick={() => setOpenMenu(openMenu === "template" ? null : "template")} className="flex items-center gap-0.5 px-1.5 py-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Indicator Templates" aria-label="Indicator Templates"><Layers className="w-3.5 h-3.5" /><ChevronDown className="w-3 h-3" /></button>
            {openMenu === "template" && (
              <div className="absolute left-0 top-9 w-64 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl p-2.5 z-50 space-y-2">
                <div className="text-[11px] font-semibold text-[var(--tv-text-muted)]">Save current indicators as template</div>
                <div className="flex gap-1">
                  <input
                    value={newTemplateName}
                    onChange={(e) => setNewTemplateName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      const c = newTemplateName.trim();
                      if (!c) return;
                      setNewTemplateName("");
                      void saveIndicatorTemplate(c);
                    }}
                    placeholder="Template name..."
                    className="flex-1 px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-xs outline-none focus:border-[var(--tv-accent)]"
                  />
                  <button onClick={() => { const c = newTemplateName.trim(); if (!c) return; setNewTemplateName(""); void saveIndicatorTemplate(c); }} className="px-2 py-1 rounded bg-[var(--tv-accent)] text-white text-[11px] cursor-pointer">Save</button>
                </div>
                <div className="border-t border-[var(--tv-border)] pt-1.5 space-y-1 max-h-48 overflow-y-auto">
                  {indicatorTemplates.length === 0 ? (
                    <div className="px-2 py-2 text-center text-[11px] text-[var(--tv-text-muted)]">No saved indicator templates</div>
                  ) : (
                    indicatorTemplates.map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-1 px-2 py-1 rounded hover:bg-[var(--tv-panel-hover)]">
                        <button onClick={() => { applyIndicatorTemplate(t.id); setOpenMenu(null); }} className="flex-1 text-left truncate cursor-pointer text-[var(--tv-text)]">{t.name}</button>
                        <button onClick={(e) => { e.stopPropagation(); void deleteIndicatorTemplate(t.id); }} aria-label={`Delete template ${t.name}`} className="p-0.5 shrink-0 text-[var(--tv-text-muted)] hover:text-[#ef5350] cursor-pointer" title="Delete template"><Trash2 className="w-3 h-3" /></button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button onClick={() => setPineImportModalOpen(true)} className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer shrink-0 whitespace-nowrap" title="Import .pine script from file or GitHub URL"><FileCode2 className="w-3.5 h-3.5 text-[#26a69a]" /><span>Pine</span></button>
          <button onClick={toggleReplay} className={`flex items-center gap-1 px-1.5 py-1 rounded cursor-pointer shrink-0 whitespace-nowrap transition ${replay.active || replay.selectingCutPoint ? "bg-[var(--tv-accent)] text-white font-medium" : "hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)]"}`} title="Bar Replay historical simulation"><Rewind className="w-3.5 h-3.5" /><span>Replay</span></button>
          <button onClick={toggleEventMarkers} className={`flex items-center gap-1 px-1.5 py-1 rounded border cursor-pointer shrink-0 whitespace-nowrap transition ${showEventMarkers ? "border-[var(--tv-accent)] text-[var(--tv-accent)] bg-[#2962ff1a]" : "border-[var(--tv-border)] text-[var(--tv-text-muted)]"}`} title="Show Earnings (E) / Dividend (D) / Split (S) markers on chart"><Calendar className="w-3.5 h-3.5" /><span>Events</span></button>
          <button onClick={() => openAlertCreator()} className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer shrink-0 whitespace-nowrap" title="Create or manage 24/7 market alerts">
            <Bell className="w-3.5 h-3.5 text-[#f59e0b]" /><span>Alerts</span>
            {activeAlertsCount > 0 && <span className="px-1 rounded-full bg-[#f59e0b]/25 text-[#f59e0b] text-[10px] font-mono">{activeAlertsCount}</span>}
          </button>
          <div className="h-4 w-px bg-[var(--tv-border)] mx-0.5 shrink-0" />
          <button onClick={() => void undoDrawing()} disabled={!drawingUndoStack.length} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed shrink-0" title="Undo drawing (⌘Z / Ctrl+Z)" aria-label="Undo drawing"><Undo2 className="w-3.5 h-3.5" /></button>
          <button onClick={() => void redoDrawing()} disabled={!drawingRedoStack.length} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed shrink-0" title="Redo drawing (⇧⌘Z / Ctrl+Y)" aria-label="Redo drawing"><Redo2 className="w-3.5 h-3.5" /></button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {layoutToast && (
            <div className="pointer-events-none fixed bottom-10 right-6 z-50 px-3 py-1.5 rounded-lg border border-[#26a69a]/40 bg-[var(--tv-panel)]/95 backdrop-blur text-[#26a69a] text-xs shadow-xl">
              {layoutToast}
            </div>
          )}
          <div className="relative">
            <button onClick={() => setOpenMenu(openMenu === "split" ? null : "split")} className={`flex items-center gap-1 px-1.5 py-1 rounded border cursor-pointer transition ${splitMode !== "1" ? "border-[var(--tv-accent)] text-[var(--tv-accent)] bg-[#2962ff1a]" : "border-[var(--tv-border)] text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)]"}`} title="Multi-chart layout & sync">
              <LayoutGrid className="w-3.5 h-3.5" /><span className="hidden 2xl:inline">{SPLIT_PRESETS.find((p) => p.mode === splitMode)?.label}</span>
            </button>
            {openMenu === "split" && <div className="absolute right-0 top-9 w-64 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl p-3 z-50">{renderSplitSync(false)}</div>}
          </div>
          <div className="relative">
            <button onClick={() => setOpenMenu(openMenu === "layout" ? null : "layout")} className="flex items-center gap-1 px-1.5 py-1 rounded border border-[var(--tv-border)] text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)] cursor-pointer" title={`Active layout: ${layoutName}`}>
              <Bookmark className="w-3.5 h-3.5 text-[var(--tv-accent)]" /><span className="max-w-[70px] truncate hidden 2xl:inline">{layoutName}</span>
            </button>
            {openMenu === "layout" && <div className="absolute right-0 top-9 w-64 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl p-3 z-50">{renderLayoutMgr(false)}</div>}
          </div>
          {marketType === "us_equity" && (
            <div className="flex items-center bg-[var(--tv-bg)] rounded p-0.5 border border-[var(--tv-border)]">
              {(["eth", "rth"] as const).map((m) => (
                <button key={m} onClick={() => setSessionMode(m)} title={m === "eth" ? "US 23x5 extended hours (overnight / pre / post)" : "Regular trading hours only (09:30-16:00 ET)"} className={`px-1.5 py-0.5 rounded cursor-pointer transition ${sessionMode === m ? "bg-[var(--tv-accent)] text-white" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}>{m.toUpperCase()}</button>
              ))}
            </div>
          )}
          <button onClick={() => setChartSettingsModalOpen(true)} className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Chart Settings (scale, countdown, colors)" aria-label="Chart Settings"><Settings className="w-3.5 h-3.5" /></button>
          <button onClick={() => void toggleFullscreen()} className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title={isFullscreen ? "Exit fullscreen" : "Fullscreen mode"} aria-label="Fullscreen mode">{isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}</button>
          <div className="relative">
            <button onClick={() => setOpenMenu(openMenu === "camera" ? null : "camera")} className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Take a snapshot" aria-label="Chart snapshot"><Camera className="w-3.5 h-3.5" /></button>
            {openMenu === "camera" && (
              <div className="absolute right-0 top-9 w-40 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl py-1 z-50 text-xs">
                <button onClick={() => { requestChartScreenshot("download"); setOpenMenu(null); }} className="w-full text-left px-3 py-1.5 hover:bg-[var(--tv-panel-hover)] cursor-pointer">Download PNG</button>
                <button onClick={() => { requestChartScreenshot("copy"); setOpenMenu(null); }} className="w-full text-left px-3 py-1.5 hover:bg-[var(--tv-panel-hover)] cursor-pointer">Copy to Clipboard</button>
              </div>
            )}
          </div>
          <button onClick={() => setMarketOverviewOpen(!marketOverviewOpen)} className={`flex items-center gap-1 px-1.5 py-1 rounded border cursor-pointer transition whitespace-nowrap ${marketOverviewOpen ? "bg-[#0ea5e9] text-white border-[#0ea5e9] font-medium" : "border-[var(--tv-border)] text-[#38bdf8] hover:border-[#38bdf8]"}`} title="Toggle US indices & market breadth dashboard" aria-label="Market Overview"><BarChart3 className="w-3.5 h-3.5" /><span>Market</span></button>
          <button onClick={() => setHeatmapFullscreen(!heatmapFullscreen)} className={`p-1.5 rounded cursor-pointer transition ${heatmapFullscreen ? "bg-[var(--tv-accent)] text-white" : "hover:bg-[var(--tv-panel-hover)] text-[#26a69a]"}`} title="Fullscreen Market Heatmap" aria-label="Market Heatmap"><MapIcon className="w-3.5 h-3.5" /></button>
          <button onClick={() => setQuantFullscreen(!quantFullscreen)} className={`flex items-center gap-1 px-1.5 py-1 rounded border cursor-pointer transition whitespace-nowrap ${quantFullscreen ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)] font-medium" : "border-[#26a69a]/50 text-[#26a69a] hover:bg-[#26a69a]/12"}`} title="Open OKX Quant Console"><Bot className="w-3.5 h-3.5" /><span>Quant<span className="hidden 2xl:inline"> Console</span></span>{quantRunningCount > 0 && <span className="px-1 rounded-full bg-[#26a69a] text-white text-[10px] font-mono">{quantRunningCount}</span>}</button>
          <button onClick={() => setBottomDrawer(!isPaperOpen, "paper")} className={`flex items-center gap-1 px-1.5 py-1 rounded border cursor-pointer transition whitespace-nowrap ${isPaperOpen ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)] font-medium" : "border-[var(--tv-border)] text-[var(--tv-text)] hover:border-[var(--tv-accent)]"}`} title="Open Paper Trading panel"><TrendingUp className="w-3.5 h-3.5" /><span>Trade</span></button>
          <button onClick={() => void loadPaneData(pane.id, true)} className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Refresh active chart data"><RefreshCw className={`w-3.5 h-3.5 ${barsLoading ? "animate-spin text-[var(--tv-accent)]" : ""}`} /></button>
          <button onClick={toggleTheme} className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Toggle dark/light theme">{theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}</button>
        </div>
      </header>

      <header className="lg:hidden shrink-0 border-b border-[var(--tv-border)] bg-[var(--tv-panel)] safe-pt select-none">
        <div className="min-h-11 px-2 py-1 flex items-center gap-1.5 overflow-hidden">
          <button
            onClick={() => setSearchModalOpen(true)}
            className="shrink-0 max-w-[46%] sm:max-w-none flex items-center gap-1.5 px-2 py-1 rounded bg-[var(--tv-bg)]/80 border border-[var(--tv-border)] cursor-pointer overflow-hidden"
            aria-label="Search symbol"
          >
            <Search className="w-3.5 h-3.5 text-[var(--tv-accent)] shrink-0" />
            <div className="min-w-0 flex flex-col items-start leading-tight sm:flex-row sm:items-center sm:gap-1.5">
              <span className="font-bold text-xs sm:text-sm text-[var(--tv-text)] truncate max-w-full">{symbol}</span>
              {(displayPrice !== null || pct !== null) && (
                <div className="flex items-center gap-1 font-mono text-[10px] sm:text-xs tabular-nums whitespace-nowrap max-w-full overflow-hidden">
                  {displayPrice !== null && <span className="text-[var(--tv-text)]">{formatPrice(displayPrice)}</span>}
                  {pct !== null && <span className={isUp ? upCls : downCls}>{isUp ? "+" : ""}{pct.toFixed(2)}%</span>}
                </div>
              )}
            </div>
          </button>
          <div className="flex-1 min-w-0 flex items-center gap-0.5 overflow-x-auto no-scrollbar">
            <button onClick={() => setIndicatorModalOpen(true)} aria-label="Indicators" title="Indicators" className="touch-target shrink-0 w-9 h-9 flex items-center justify-center rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer"><Activity className="w-4 h-4 text-[var(--tv-accent)]" /></button>
            <button onClick={() => openAlertCreator()} aria-label="Alerts Center" title="Alerts Center" className="touch-target shrink-0 relative w-9 h-9 flex items-center justify-center rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer">
              <Bell className="w-4 h-4 text-[#f59e0b]" />
              {activeAlertsCount > 0 && <span className="absolute top-1 right-1 min-w-3.5 h-3.5 px-1 rounded-full bg-[#f59e0b] text-black text-[9px] font-bold flex items-center justify-center">{activeAlertsCount}</span>}
            </button>
            <button onClick={() => setQuantFullscreen(true)} aria-label="Quant Console" title="OKX Quant Console" className="touch-target shrink-0 relative w-9 h-9 flex items-center justify-center rounded hover:bg-[var(--tv-panel-hover)] text-[#26a69a] cursor-pointer">
              <Bot className="w-4 h-4" />
              {quantRunningCount > 0 && <span className="absolute top-1 right-1 min-w-3.5 h-3.5 px-1 rounded-full bg-[#26a69a] text-white text-[9px] font-bold flex items-center justify-center">{quantRunningCount}</span>}
            </button>
            <button onClick={() => setMarketOverviewOpen(!marketOverviewOpen)} aria-label="Market Overview" title="Market Overview" className={`touch-target shrink-0 w-9 h-9 flex items-center justify-center rounded hover:bg-[var(--tv-panel-hover)] cursor-pointer ${marketOverviewOpen ? "text-white bg-[#0ea5e9]" : "text-[#38bdf8]"}`}><BarChart3 className="w-4 h-4" /></button>
            <button onClick={() => { useAppStore.getState().setRightPanelTab("heatmap"); useAppStore.getState().setMobileSheet("market"); }} aria-label="Market Heatmap" title="Market Heatmap" className="touch-target shrink-0 w-9 h-9 flex items-center justify-center rounded hover:bg-[var(--tv-panel-hover)] text-[#26a69a] cursor-pointer"><MapIcon className="w-4 h-4" /></button>
            <button onClick={() => setPineImportModalOpen(true)} aria-label="Import Pine Script" title="Import .pine" className="touch-target shrink-0 w-9 h-9 flex items-center justify-center rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer"><FileCode2 className="w-4 h-4 text-[#26a69a]" /></button>
            <button onClick={() => void loadPaneData(pane.id, true)} aria-label="Refresh data" title="Refresh" className="touch-target shrink-0 w-9 h-9 flex items-center justify-center rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer"><RefreshCw className={`w-4 h-4 ${barsLoading ? "animate-spin text-[var(--tv-accent)]" : ""}`} /></button>
          </div>
          <button onClick={() => setMobileSettingsOpen(true)} aria-label="More chart settings" title="More settings" className="touch-target shrink-0 w-9 h-9 flex items-center justify-center rounded border border-[var(--tv-border)]/70 hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)] cursor-pointer"><SlidersHorizontal className="w-4 h-4" /></button>
        </div>
        <div className="h-9 px-2 border-t border-[var(--tv-border)]/70 flex items-center gap-1 overflow-x-auto no-scrollbar text-xs">
          {ALL_INTERVALS.map((it) => (
            <button key={it.value} onClick={() => setInterval(it.value)} className={`px-2.5 py-1 rounded shrink-0 cursor-pointer transition ${interval === it.value ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] active:bg-[var(--tv-panel-hover)]"}`}>{it.label}</button>
          ))}
          <div className="h-4 w-px bg-[var(--tv-border)] mx-0.5 shrink-0" />
          <button onClick={toggleReplay} className={`flex items-center gap-1 px-2.5 py-1 rounded shrink-0 cursor-pointer transition ${replay.active || replay.selectingCutPoint ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] border border-[var(--tv-border)]"}`}><Rewind className="w-3 h-3" /><span>Replay</span></button>
        </div>
      </header>

      {mobileSettingsOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-black/60 backdrop-blur-[1px]" onClick={() => setMobileSettingsOpen(false)}>
          <div className="w-full max-h-[85dvh] rounded-t-2xl border-t border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl flex flex-col overflow-hidden safe-pb" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-[var(--tv-border)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-[var(--tv-text)]">Chart & Terminal Settings</span>
                {layoutToast && <span className="px-2 py-0.5 rounded bg-[#26a69a]/20 text-[#26a69a] text-[11px]">{layoutToast}</span>}
              </div>
              <button onClick={() => setMobileSettingsOpen(false)} aria-label="Close settings" className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={() => { setMobileSettingsOpen(false); setCompareModalOpen(true); }} className="flex items-center justify-center gap-1.5 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] cursor-pointer"><CirclePlus className="w-3.5 h-3.5 text-[var(--tv-accent)]" /><span>Compare Symbols</span></button>
                <button onClick={() => { setMobileSettingsOpen(false); setChartSettingsModalOpen(true); }} className="flex items-center justify-center gap-1.5 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] cursor-pointer"><Settings className="w-3.5 h-3.5 text-[var(--tv-accent)]" /><span>Scale & Countdown</span></button>
                <button onClick={() => { requestChartScreenshot("download"); setMobileSettingsOpen(false); }} className="flex items-center justify-center gap-1.5 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] cursor-pointer"><Camera className="w-3.5 h-3.5 text-[#26a69a]" /><span>Export PNG</span></button>
                <button onClick={() => { setMobileSettingsOpen(false); setBottomDrawer(true, "paper"); }} className="flex items-center justify-center gap-1.5 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] cursor-pointer"><TrendingUp className="w-3.5 h-3.5 text-[#f59e0b]" /><span>Paper Trading</span></button>
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--tv-text-muted)]">Chart Style</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CHART_STYLES.map((st) => <button key={st.value} onClick={() => setChartStyle(st.value)} className={`py-2 px-2 rounded border text-center cursor-pointer transition ${chartStyle === st.value ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)] font-medium" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}>{st.label}</button>)}
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-[var(--tv-text-muted)]">Overlays & Session Rules</div>
                {marketType === "us_equity" && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button onClick={() => setSessionMode("eth")} className={`py-2 rounded border cursor-pointer ${sessionMode === "eth" ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}>ETH 23×5 Extended</button>
                    <button onClick={() => setSessionMode("rth")} className={`py-2 rounded border cursor-pointer ${sessionMode === "rth" ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}>RTH Regular</button>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-1.5">
                  {marketType === "us_equity" && <button onClick={toggleSessionHighlight} className={`py-2 px-2 rounded border cursor-pointer ${showSessionHighlight ? "border-[var(--tv-accent)] text-[var(--tv-accent)] bg-[#2962ff1a]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text-muted)]"}`}>{showSessionHighlight ? "✓ Session Shading" : "Session Shading"}</button>}
                  <button onClick={toggleEventMarkers} className={`py-2 px-2 rounded border cursor-pointer ${showEventMarkers ? "border-[var(--tv-accent)] text-[var(--tv-accent)] bg-[#2962ff1a]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text-muted)]"}`}>{showEventMarkers ? "✓ E/D/S Events" : "E/D/S Events"}</button>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--tv-text-muted)]">Appearance & Timezone</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button onClick={toggleTheme} className="flex items-center justify-center gap-1.5 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] cursor-pointer">{theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}<span>{theme === "dark" ? "Light Theme" : "Dark Theme"}</span></button>
                  <button onClick={toggleColorScheme} className="flex items-center justify-center gap-1.5 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] cursor-pointer"><ArrowUpDown className="w-3.5 h-3.5" /><span>{colorScheme === "intl" ? "Green Up / Red Down" : "Red Up / Green Down"}</span></button>
                </div>
                <select value={timezone} onChange={(e) => setTimezone(e.target.value as TimezoneMode)} className="w-full px-3 py-2 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs text-[var(--tv-text)] outline-none">
                  <option value="America/New_York">New York (ET)</option>
                  <option value="Asia/Shanghai">Beijing (UTC+8)</option>
                  <option value="local">Local Time</option>
                </select>
              </div>
              {renderSplitSync(true)}
              {renderLayoutMgr(true)}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
