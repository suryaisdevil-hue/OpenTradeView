import {
  Activity, BarChart3, Brush, ChevronRight, Crosshair, Eye, EyeOff, Infinity as InfinityIcon,
  Layers, Lock, Magnet, MessageSquare, PenTool, Ruler, SlidersHorizontal, Star, Target, Trash2,
  TrendingUp, Unlock, Waves, ZoomIn,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import type { DrawingTool } from "../types/market";

export interface ToolItem { id: DrawingTool; label: string; section?: string; }
export interface ToolGroup { key: string; title: string; icon: ComponentType<{ className?: string }>; items: ToolItem[]; }

export const TOOL_GROUPS: ToolGroup[] = [
  {
    key: "lines", title: "Trend Lines & Channels", icon: TrendingUp,
    items: [
      { id: "trend_line", label: "Trend Line" }, { id: "ray", label: "Ray (extend right)" },
      { id: "info_line", label: "Info Line (delta/angle)" }, { id: "extended_line", label: "Extended Line" },
      { id: "horizontal_line", label: "Horizontal Line" }, { id: "horizontal_ray", label: "Horizontal Ray" },
      { id: "vertical_line", label: "Vertical Line" }, { id: "parallel_channel", label: "Parallel Channel" },
      { id: "pitchfork", label: "Pitchfork" },
    ],
  },
  {
    key: "fib_gann", title: "Fib & Gann", icon: SlidersHorizontal,
    items: [
      { id: "fib_retracement", label: "Fib Retracement", section: "Fibonacci" }, { id: "fib_extension", label: "Trend-Based Fib Extension" },
      { id: "fib_channel", label: "Fib Channel" }, { id: "fib_time_zone", label: "Fib Time Zone" },
      { id: "fib_speed_fan", label: "Fib Speed Resistance Fan" }, { id: "fib_trend_time", label: "Trend-Based Fib Time" },
      { id: "fib_circles", label: "Fib Circles" }, { id: "fib_spiral", label: "Fib Spiral" },
      { id: "fib_speed_arcs", label: "Fib Speed Resistance Arcs" }, { id: "fib_wedge", label: "Fib Wedge" },
      { id: "pitchfan", label: "Pitchfan" }, { id: "gann_box", label: "Gann Box", section: "Gann" },
      { id: "gann_square_fixed", label: "Gann Square Fixed" }, { id: "gann_square", label: "Gann Square" }, { id: "gann_fan", label: "Gann Fan" },
    ],
  },
  {
    key: "brush_shapes", title: "Brushes & Shapes", icon: Brush,
    items: [
      { id: "brush", label: "Brush" }, { id: "highlighter", label: "Highlighter" },
      { id: "rectangle", label: "Rectangle" }, { id: "ellipse", label: "Ellipse" }, { id: "triangle", label: "Triangle" },
      { id: "path", label: "Path (double-click to finish)" }, { id: "arrow_line", label: "Arrow" },
      { id: "arrow_up", label: "Arrow Mark Up" }, { id: "arrow_down", label: "Arrow Mark Down" },
    ],
  },
  {
    key: "annotations", title: "Text & Annotations", icon: MessageSquare,
    items: [{ id: "text_note", label: "Text" }, { id: "price_label", label: "Price Label" }, { id: "callout", label: "Callout" }],
  },
  {
    key: "patterns", title: "Patterns, Waves & Cycles", icon: Waves,
    items: [
      { id: "harmonic_xabcd", label: "XABCD Pattern", section: "Patterns" },
      { id: "cypher_pattern", label: "Cypher Pattern" },
      { id: "head_shoulders", label: "Head and Shoulders" },
      { id: "abcd_pattern", label: "ABCD Pattern" },
      { id: "triangle_pattern", label: "Triangle Pattern" },
      { id: "three_drives", label: "Three Drives Pattern" },
      { id: "elliott_wave", label: "Elliott Impulse Wave (12345)", section: "Elliott Wave" },
      { id: "elliott_correction", label: "Elliott Correction Wave (ABC)" },
      { id: "elliott_triangle", label: "Elliott Triangle Wave (ABCDE)" },
      { id: "elliott_double_combo", label: "Elliott Double Combo (WXY)" },
      { id: "elliott_triple_combo", label: "Elliott Triple Combo (WXYXZ)" },
      { id: "cyclic_lines", label: "Cyclic Lines", section: "Cycles" },
      { id: "time_cycles", label: "Time Cycles" },
      { id: "sine_line", label: "Sine Line" },
    ],
  },
  {
    key: "position_measure", title: "Forecast, Volume & Measure", icon: Target,
    items: [
      { id: "long_position", label: "Long Position", section: "Forecasting" },
      { id: "short_position", label: "Short Position" },
      { id: "forecast", label: "Forecast" },
      { id: "bars_pattern", label: "Bars Pattern" },
      { id: "ghost_feed", label: "Ghost Feed" },
      { id: "projection", label: "Projection" },
      { id: "anchored_vwap", label: "Anchored VWAP", section: "Volume-Based" },
      { id: "frvp", label: "Fixed Range Volume Profile" },
      { id: "anchored_vp", label: "Anchored Volume Profile" },
      { id: "price_range", label: "Price Range", section: "Measure" },
      { id: "date_range", label: "Date Range" },
      { id: "date_price_range", label: "Date and Price Range" },
    ],
  },
];

const btnCls = (active: boolean, tone = "accent") =>
  `w-8 h-8 flex items-center justify-center rounded transition cursor-pointer ${
    active
      ? tone === "solid" ? "bg-[var(--tv-accent)] text-white"
      : tone === "warn" ? "bg-[#f59e0b1f] text-[#f59e0b] border border-[#f59e0b]/60"
      : "bg-[#2962ff24] text-[var(--tv-accent)] border border-[var(--tv-accent)]/60"
      : "text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)] hover:text-[var(--tv-text)]"
  }`;

export function LeftDrawingBar() {
  const pane = useActivePane();
  const {
    activeTool, magnetMode, stayInDrawingMode, allDrawingsLocked, visibilityLayers, favoriteTools,
    showFavoritesBar, selectedDrawingId, setActiveTool, cycleMagnetMode, toggleStayInDrawingMode,
    toggleAllDrawingsLocked, setVisibilityLayer, toggleHideAllLayers, toggleFavoriteTool,
    toggleFavoritesBar, deleteDrawing, clearPaneDrawings, setRightPanelTab,
  } = useAppStore(
    useShallow((s) => ({
      activeTool: s.activeTool, magnetMode: s.magnetMode, stayInDrawingMode: s.stayInDrawingMode,
      allDrawingsLocked: s.allDrawingsLocked, visibilityLayers: s.visibilityLayers,
      favoriteTools: s.favoriteTools, showFavoritesBar: s.showFavoritesBar, selectedDrawingId: s.selectedDrawingId,
      setActiveTool: s.setActiveTool, cycleMagnetMode: s.cycleMagnetMode, toggleStayInDrawingMode: s.toggleStayInDrawingMode,
      toggleAllDrawingsLocked: s.toggleAllDrawingsLocked, setVisibilityLayer: s.setVisibilityLayer,
      toggleHideAllLayers: s.toggleHideAllLayers, toggleFavoriteTool: s.toggleFavoriteTool,
      toggleFavoritesBar: s.toggleFavoritesBar, deleteDrawing: s.deleteDrawing, clearPaneDrawings: s.clearPaneDrawings,
      setRightPanelTab: s.setRightPanelTab,
    }))
  );

  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [visOpen, setVisOpen] = useState(false);
  const [groupLast, setGroupLast] = useState<Record<string, DrawingTool>>({
    lines: "trend_line", fib_gann: "fib_retracement", brush_shapes: "brush",
    annotations: "text_note", patterns: "elliott_wave", position_measure: "long_position",
  });

  const selectTool = (k: string, id: DrawingTool) => { setGroupLast((p) => ({ ...p, [k]: id })); setActiveTool(id); setOpenGroup(null); };
  const magnetLabel = magnetMode === "off" ? "Magnet: Off (click for Weak Magnet)" : magnetMode === "weak" ? "Weak Magnet: snaps to nearby OHLC (click for Strong)" : "Strong Magnet: snaps strictly to nearest bar OHLC (click to turn off)";
  const anyHidden = !visibilityLayers.drawings || !visibilityLayers.indicators || !visibilityLayers.scriptsAndPositions;

  return (
    <aside className="hidden lg:flex relative w-11 shrink-0 flex-col items-center py-2 gap-1 border-r border-[var(--tv-border)] bg-[var(--tv-panel)] z-40">
      <button onClick={() => { setActiveTool("crosshair"); setOpenGroup(null); setVisOpen(false); }} title="Crosshair (Esc)" className={btnCls(activeTool === "crosshair", "solid")}><Crosshair className="w-4 h-4" /></button>

      {TOOL_GROUPS.map((g) => {
        const Icon = g.icon;
        const cur = groupLast[g.key] ?? g.items[0].id;
        return (
          <div key={g.key} className="relative flex items-center">
            <button onClick={() => { setVisOpen(false); selectTool(g.key, cur); }} onContextMenu={(e) => { e.preventDefault(); setVisOpen(false); setOpenGroup(openGroup === g.key ? null : g.key); }} title={`${g.title} (click to use active tool, arrow to expand)`} className={btnCls(g.items.some((i) => i.id === activeTool), "solid")}>
              <Icon className="w-4 h-4" />
            </button>
            <button onClick={() => { setVisOpen(false); setOpenGroup(openGroup === g.key ? null : g.key); }} aria-label={`Expand ${g.title}`} title={`Expand ${g.title}`} className="absolute -right-1 bottom-0.5 w-3 h-3 flex items-center justify-center text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer"><ChevronRight className="w-2.5 h-2.5" /></button>
            {openGroup === g.key && (
              <div className="absolute left-11 top-0 w-64 max-h-[76vh] overflow-y-auto rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl py-1.5 z-40" onMouseLeave={() => setOpenGroup(null)}>
                <div className="px-3 py-1 text-[10px] font-semibold text-[var(--tv-text-muted)] border-b border-[var(--tv-border)] mb-1">{g.title}</div>
                {g.items.map((it) => {
                  const fav = favoriteTools.includes(it.id);
                  return (
                    <div key={it.id}>
                      {it.section && <div className="px-3 pt-2 pb-1 text-[10px] font-semibold text-[var(--tv-accent)] uppercase tracking-wider border-t border-[var(--tv-border)]/50 first:border-t-0">{it.section}</div>}
                      <div className={`flex items-center justify-between px-2 py-1 text-xs transition ${activeTool === it.id ? "bg-[#2962ff28] text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)]"}`}>
                        <button onClick={() => selectTool(g.key, it.id)} className="flex-1 text-left px-1 py-0.5 flex items-center gap-1.5 cursor-pointer truncate">
                          <span className="truncate">{it.label}</span>
                          {it.id === "frvp" && <BarChart3 className="w-3 h-3 opacity-60 shrink-0" />}
                          {it.id === "anchored_vwap" && <Activity className="w-3 h-3 opacity-60 shrink-0" />}
                          {it.id === "text_note" && <PenTool className="w-3 h-3 opacity-60 shrink-0" />}
                        </button>
                        <button type="button" onClick={(e) => { e.stopPropagation(); toggleFavoriteTool(it.id); }} title={fav ? "Remove from favorites" : "Add to floating favorites bar"} aria-label={`Favorite ${it.label}`} className={`p-1 rounded cursor-pointer ${fav ? "text-[#f59e0b]" : "text-[var(--tv-text-muted)]/50 hover:text-[#f59e0b]"}`}><Star className={`w-3 h-3 ${fav ? "fill-current" : ""}`} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <button onClick={() => { setActiveTool("measure"); setOpenGroup(null); }} title="Measure (price change, bars & duration)" className={btnCls(activeTool === "measure", "solid")}><Ruler className="w-4 h-4" /></button>
      <button onClick={() => { setActiveTool("zoom_box"); setOpenGroup(null); }} title="Zoom In (drag to zoom area)" className={btnCls(activeTool === "zoom_box", "solid")}><ZoomIn className="w-4 h-4" /></button>
      <div className="w-6 h-px bg-[var(--tv-border)] my-0.5" />

      <button onClick={cycleMagnetMode} title={magnetLabel} className={`relative ${btnCls(magnetMode !== "off")}`}>
        <Magnet className="w-4 h-4" />
        {magnetMode !== "off" && <span className={`absolute -top-0.5 -right-0.5 text-[8px] px-0.5 rounded text-white font-bold ${magnetMode === "strong" ? "bg-[var(--tv-accent)]" : "bg-[#f59e0b]"}`}>{magnetMode === "strong" ? "S" : "W"}</span>}
      </button>
      <button onClick={toggleStayInDrawingMode} title={stayInDrawingMode ? "Stay in Drawing Mode: On" : "Enable Stay in Drawing Mode"} className={btnCls(stayInDrawingMode)}><InfinityIcon className="w-4 h-4" /></button>
      <button onClick={toggleAllDrawingsLocked} title={allDrawingsLocked ? "Unlock all drawings" : "Lock all drawings"} className={btnCls(allDrawingsLocked, "warn")}>{allDrawingsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}</button>

      <div className="relative flex items-center">
        <button onClick={toggleHideAllLayers} title={anyHidden ? "Show all layers" : "Hide all drawings, indicators & scripts"} className={btnCls(anyHidden, "warn")}>{anyHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
        <button onClick={() => { setOpenGroup(null); setVisOpen(!visOpen); }} aria-label="Layer visibility options" title="Layer visibility (drawings / indicators / scripts)" className="absolute -right-1 bottom-0.5 w-3 h-3 flex items-center justify-center text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer"><ChevronRight className="w-2.5 h-2.5" /></button>
        {visOpen && (
          <div className="absolute left-11 bottom-0 w-48 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl py-1.5 z-40 text-xs" onMouseLeave={() => setVisOpen(false)}>
            <div className="px-3 py-1 text-[10px] font-semibold text-[var(--tv-text-muted)] border-b border-[var(--tv-border)] mb-1">Layer Visibility</div>
            {([["drawings", "Show Drawings"], ["indicators", "Show Indicators"], ["scriptsAndPositions", "Show Scripts & Positions"]] as const).map(([k, lbl]) => (
              <label key={k} className="flex items-center justify-between px-3 py-1.5 hover:bg-[var(--tv-panel-hover)] cursor-pointer">
                <span>{lbl}</span>
                <input type="checkbox" checked={visibilityLayers[k]} onChange={(e) => setVisibilityLayer(k, e.target.checked)} className="accent-[var(--tv-accent)]" />
              </label>
            ))}
          </div>
        )}
      </div>

      <button onClick={toggleFavoritesBar} title={showFavoritesBar ? "Hide favorites bar" : "Show favorites bar"} className={`w-8 h-8 flex items-center justify-center rounded transition cursor-pointer ${showFavoritesBar && favoriteTools.length > 0 ? "text-[#f59e0b] bg-[#f59e0b1a]" : "text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)] hover:text-[var(--tv-text)]"}`}><Star className={`w-4 h-4 ${showFavoritesBar && favoriteTools.length > 0 ? "fill-current" : ""}`} /></button>
      <button onClick={() => setRightPanelTab("objects")} title="Open Object Tree" className="w-8 h-8 flex items-center justify-center rounded text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)] hover:text-[var(--tv-text)] cursor-pointer transition"><Layers className="w-4 h-4" /></button>

      <div className="mt-auto flex flex-col items-center gap-1">
        {pane.drawings.length > 0 && <span className="text-[10px] text-[var(--tv-text-muted)]" title="Drawings on active symbol">{pane.drawings.length}</span>}
        <button
          disabled={!selectedDrawingId && !pane.drawings.length}
          onClick={() => { if (selectedDrawingId) void deleteDrawing(selectedDrawingId); else if (pane.drawings.length && window.confirm(`Clear all ${pane.drawings.length} drawings on ${pane.symbol}?`)) void clearPaneDrawings(pane.id); }}
          title={selectedDrawingId ? "Delete selected drawing (Delete)" : "Clear all drawings on symbol"}
          className={`w-8 h-8 flex items-center justify-center rounded transition ${selectedDrawingId || pane.drawings.length ? "text-[#ef5350] hover:bg-[#ef535022] cursor-pointer" : "text-[var(--tv-text-muted)] opacity-35 cursor-not-allowed"}`}
        ><Trash2 className="w-4 h-4" /></button>
      </div>
    </aside>
  );
}
