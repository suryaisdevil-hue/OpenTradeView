import { ChevronDown, ChevronUp, LayoutGrid } from "lucide-react";
import { useState } from "react";
import type { MountedScriptOverlay, PineTableDrawing } from "../types/market";

const POS_CLS: Record<string, string> = {
  top_left: "top-14 left-2", top_center: "top-14 left-1/2 -translate-x-1/2", top_right: "top-12 right-[74px]",
  middle_left: "top-1/2 -translate-y-1/2 left-2", middle_center: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
  middle_right: "top-1/2 -translate-y-1/2 right-[74px]", bottom_left: "bottom-8 left-2",
  bottom_center: "bottom-8 left-1/2 -translate-x-1/2", bottom_right: "bottom-8 right-[74px]",
};
const FS_CLS: Record<string, string> = {
  tiny: "text-[10px] leading-tight", small: "text-[11px] leading-tight", normal: "text-xs leading-snug",
  large: "text-sm leading-snug", huge: "text-sm leading-snug",
};

function TableCard({ table, scriptName }: { table: PineTableDrawing; scriptName: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const bg = table.bgcolor && table.bgcolor !== "na" ? table.bgcolor : "rgba(15, 23, 42, 0.92)";
  const fc = table.frame_color && table.frame_color !== "na" ? table.frame_color : "rgba(51, 65, 85, 0.7)";
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto absolute z-20 ${POS_CLS[table.position] || POS_CLS.top_right} max-w-[calc(100%-5.2rem)] shadow-xl rounded overflow-hidden backdrop-blur-[3px] transition-all`}
      style={{ backgroundColor: bg, border: `${Math.max(1, table.frame_width || 1)}px solid ${fc}` }}
    >
      <button type="button" onClick={() => setCollapsed((v) => !v)} className="w-full flex items-center justify-between gap-2 px-2 py-1 text-[10px] text-slate-300 bg-black/25 hover:bg-black/40 border-b border-white/10 cursor-pointer" title="Collapse/expand dashboard">
        <span className="flex items-center gap-1 truncate font-medium"><LayoutGrid className="w-3 h-3 text-[#38bdf8] shrink-0" /><span className="truncate">{scriptName}</span></span>
        {collapsed ? <ChevronDown className="w-3 h-3 shrink-0" /> : <ChevronUp className="w-3 h-3 shrink-0" />}
      </button>
      {!collapsed && (
        <div className="overflow-x-auto max-h-[45vh] overflow-y-auto">
          <table className="border-collapse font-mono">
            <tbody>
              {table.cells.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => {
                    if (cell?._merged) return null;
                    const bc = table.border_color && table.border_color !== "na" ? table.border_color : "rgba(51, 65, 85, 0.45)";
                    return (
                      <td
                        key={cIdx} colSpan={cell._merge_parent?.colspan ?? 1} rowSpan={cell._merge_parent?.rowspan ?? 1}
                        title={cell.tooltip || undefined}
                        className={`px-1.5 py-0.5 whitespace-nowrap ${FS_CLS[cell.text_size || ""] || "text-[10px] sm:text-[11px] leading-tight"}`}
                        style={{
                          backgroundColor: cell.bgcolor && cell.bgcolor !== "na" ? cell.bgcolor : "transparent",
                          color: cell.text_color && cell.text_color !== "na" ? cell.text_color : "#e2e8f0",
                          textAlign: (cell.text_halign as "left" | "center" | "right" | undefined) || "center",
                          verticalAlign: (cell.text_valign as "top" | "middle" | "bottom" | undefined) || "middle",
                          border: (table.border_width ?? 1) > 0 ? `${table.border_width || 1}px solid ${bc}` : "none",
                        }}
                      >
                        {cell.text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function PineTableOverlay({ scripts }: { scripts: MountedScriptOverlay[] }) {
  const visibleTables = scripts.filter((s) => s.visible).flatMap((sc) =>
    sc.tables.map((table) => ({ scriptId: sc.id, scriptName: sc.shortTitle || sc.name, table }))
  );
  if (!visibleTables.length) return null;
  return <>{visibleTables.map((it) => <TableCard key={`${it.scriptId}-${it.table.id}`} table={it.table} scriptName={it.scriptName} />)}</>;
}
