import { GripVertical, Star, X } from "lucide-react";
import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../store/useAppStore";
import { DRAWING_TOOL_LABELS } from "../utils/drawingMath";

const SHORT_LABELS: Record<string, string> = {
  trend_line: "Trend", ray: "Ray", info_line: "Info Line", extended_line: "Extended",
  horizontal_line: "Horz Line", horizontal_ray: "Horz Ray", vertical_line: "Vert Line", parallel_channel: "Channel",
  pitchfork: "Pitchfork", fib_retracement: "Fib Ret", fib_extension: "Fib Ext", fib_channel: "Fib Ch",
  fib_time_zone: "Fib TZ", fib_speed_fan: "Fib Fan", fib_trend_time: "Trend T", fib_circles: "Fib Circ",
  fib_spiral: "Spiral", fib_speed_arcs: "Fib Arc", fib_wedge: "Wedge", pitchfan: "Pitchfan",
  gann_box: "Gann Box", gann_square_fixed: "Gann Fix", gann_square: "Gann Sq", gann_fan: "Gann Fan",
  brush: "Brush", highlighter: "Highlight", rectangle: "Rect", ellipse: "Ellipse", triangle: "Triangle",
  path: "Path", arrow_line: "Arrow", arrow_up: "Up", arrow_down: "Down", text_note: "Text",
  price_label: "Price", callout: "Callout", long_position: "Long", short_position: "Short",
  price_range: "P Range", date_range: "D Range", date_price_range: "D&P", frvp: "FRVP",
  anchored_vwap: "VWAP", elliott_wave: "Elliott", harmonic_xabcd: "XABCD", head_shoulders: "H&S", abcd_pattern: "ABCD",
};

export function FloatingFavoritesBar() {
  const { activeTool, favoriteTools, showFavoritesBar, setActiveTool, toggleFavoritesBar } = useAppStore(
    useShallow((s) => ({
      activeTool: s.activeTool, favoriteTools: s.favoriteTools, showFavoritesBar: s.showFavoritesBar,
      setActiveTool: s.setActiveTool, toggleFavoritesBar: s.toggleFavoritesBar,
    }))
  );
  const [pos, setPos] = useState(() => ({ x: 240, y: typeof window !== "undefined" ? Math.max(60, window.innerHeight - 96) : 560 }));
  const dragRef = useRef<{ pid: number; sx: number; sy: number; ox: number; oy: number } | null>(null);

  if (!showFavoritesBar || !favoriteTools.length) return null;

  return (
    <div style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()} className="hidden sm:flex fixed z-30 items-center gap-1 px-1.5 py-1 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)]/95 backdrop-blur shadow-xl text-[11px] select-none">
      <div
        onPointerDown={(e) => {
          dragRef.current = { pid: e.pointerId, sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y };
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || d.pid !== e.pointerId) return;
          setPos({ x: Math.max(48, Math.min(window.innerWidth - 260, d.ox + (e.clientX - d.sx))), y: Math.max(44, Math.min(window.innerHeight - 80, d.oy + (e.clientY - d.sy))) });
        }}
        onPointerUp={(e) => { if (dragRef.current?.pid === e.pointerId) dragRef.current = null; }}
        title="Drag favorites toolbar"
        className="flex items-center px-0.5 py-1 text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="w-3.5 h-3.5" /><Star className="w-3 h-3 text-[#f59e0b] fill-current ml-0.5" />
      </div>
      <div className="flex items-center gap-0.5 max-w-[360px] overflow-x-auto no-scrollbar">
        {favoriteTools.map((t) => (
          <button key={t} type="button" onClick={() => setActiveTool(t)} title={DRAWING_TOOL_LABELS[t]} className={`px-2 py-1 rounded whitespace-nowrap cursor-pointer transition ${activeTool === t ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)]"}`}>
            {SHORT_LABELS[t] ?? DRAWING_TOOL_LABELS[t]}
          </button>
        ))}
      </div>
      <button type="button" onClick={toggleFavoritesBar} title="Hide favorites bar" aria-label="Hide favorites bar" className="p-1 text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer"><X className="w-3 h-3" /></button>
    </div>
  );
}
