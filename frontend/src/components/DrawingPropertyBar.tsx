import { BellPlus, Eye, EyeOff, Lock, Trash2, Unlock, X } from "lucide-react";
import { useAppStore, useActivePane } from "../store/useAppStore";
import { DRAWING_TOOL_LABELS } from "../utils/drawingMath";

const COLOR_PALETTE = [
  "#2962ff",
  "#26a69a",
  "#ef5350",
  "#f59e0b",
  "#a855f7",
  "#ec4899",
  "#38bdf8",
  "#d1d4dc",
];

export function DrawingPropertyBar() {
  const pane = useActivePane();
  const selectedDrawingId = useAppStore((s) => s.selectedDrawingId);
  const setSelectedDrawingId = useAppStore((s) => s.setSelectedDrawingId);
  const updateDrawing = useAppStore((s) => s.updateDrawing);
  const deleteDrawing = useAppStore((s) => s.deleteDrawing);
  const openAlertCreator = useAppStore((s) => s.openAlertCreator);

  const selected = pane.drawings.find((d) => d.id === selectedDrawingId);
  if (!selected) return null;

  const currentColor = selected.style.color || "#2962ff";
  const currentWidth = selected.style.lineWidth || 2;
  const currentStyle = selected.style.lineStyle || "solid";

  return (
    <div
      className="absolute top-7 right-[74px] max-w-[calc(100%-5.5rem)] overflow-x-auto no-scrollbar whitespace-nowrap z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)]/95 backdrop-blur shadow-xl text-xs"
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span className="font-semibold text-[var(--tv-text)] pr-1 border-r border-[var(--tv-border)] shrink-0">
        {DRAWING_TOOL_LABELS[selected.tool_type] ?? selected.tool_type}
      </span>

      {/* Color palette */}
      <div className="flex items-center gap-1 shrink-0">
        {COLOR_PALETTE.map((c) => (
          <button
            key={c}
            onClick={() => void updateDrawing(selected.id, { style: { color: c } })}
            className={`w-4 h-4 rounded-full shrink-0 cursor-pointer transition ${
              currentColor === c ? "ring-2 ring-white scale-110" : "opacity-80 hover:opacity-100"
            }`}
            style={{ backgroundColor: c }}
            title={c}
          />
        ))}
      </div>

      <div className="h-4 w-px bg-[var(--tv-border)] shrink-0" />

      {/* Line width */}
      <div className="flex items-center gap-0.5 shrink-0">
        {[1, 2, 3, 4].map((w) => (
          <button
            key={w}
            onClick={() => void updateDrawing(selected.id, { style: { lineWidth: w } })}
            className={`px-1.5 py-0.5 rounded shrink-0 cursor-pointer ${
              currentWidth === w ? "bg-[var(--tv-accent)] text-white" : "text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)]"
            }`}
            title={`Width ${w}px`}
          >
            {w}px
          </button>
        ))}
      </div>

      {/* Line style */}
      <select
        value={currentStyle}
        onChange={(e) =>
          void updateDrawing(selected.id, {
            style: { lineStyle: e.target.value as "solid" | "dashed" | "dotted" },
          })
        }
        className="px-1.5 py-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-[var(--tv-text)] outline-none cursor-pointer shrink-0"
      >
        <option value="solid">Solid</option>
        <option value="dashed">Dashed</option>
        <option value="dotted">Dotted</option>
      </select>

      {/* Inline text annotation editor */}
      {selected.tool_type === "text_note" && (
        <input
          value={selected.style.text ?? ""}
          onChange={(e) => void updateDrawing(selected.id, { style: { text: e.target.value } })}
          placeholder="Enter text note..."
          className="w-32 sm:w-36 px-2 py-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs text-[var(--tv-text)] outline-none focus:border-[var(--tv-accent)] shrink-0"
        />
      )}

      {["horizontal_line", "trend_line", "ray"].includes(selected.tool_type) && (
        <button
          onClick={() =>
            openAlertCreator({
              symbol: pane.symbol,
              interval: pane.interval,
              kind: "drawing_cross_up",
              drawingId: selected.id,
            })
          }
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#f59e0b]/20 text-[#f59e0b] hover:bg-[#f59e0b]/30 cursor-pointer shrink-0"
          title="Attach a 24/7 breakout alert to this drawing"
        >
          <BellPlus className="w-3.5 h-3.5" />
          <span>Add Alert</span>
        </button>
      )}

      <div className="h-4 w-px bg-[var(--tv-border)] shrink-0" />

      <button
        onClick={() => void updateDrawing(selected.id, { locked: !selected.locked })}
        aria-label={selected.locked ? "Unlock drawing" : "Lock drawing"}
        className={`p-1 rounded hover:bg-[var(--tv-panel-hover)] cursor-pointer shrink-0 ${
          selected.locked ? "text-[#f59e0b]" : "text-[var(--tv-text-muted)]"
        }`}
        title={selected.locked ? "Unlock drawing" : "Lock drawing"}
      >
        {selected.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
      </button>

      <button
        onClick={() => void updateDrawing(selected.id, { visible: !selected.visible })}
        aria-label={selected.visible ? "Hide drawing" : "Show drawing"}
        className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer shrink-0"
        title={selected.visible ? "Hide" : "Show"}
      >
        {selected.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
      </button>

      <button
        onClick={() => void deleteDrawing(selected.id)}
        aria-label="Delete drawing"
        className="p-1 rounded hover:bg-[#ef535022] text-[#ef5350] cursor-pointer shrink-0"
        title="Delete drawing (Delete)"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>

      <button
        onClick={() => setSelectedDrawingId(null)}
        aria-label="Deselect"
        className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer shrink-0"
        title="Done editing"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
