import {
  BarChart3, Bell, CalendarDays, ChevronLeft, ChevronRight, Database,
  Filter, Layers, LayoutGrid, List, Maximize2, Newspaper, StickyNote,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import type { RightPanelTab } from "../types/market";

export const RIGHT_RAIL_ITEMS: Array<{ id: RightPanelTab; label: string; title: string; icon: typeof List }> = [
  { id: "watchlist", label: "Watchlist", title: "Watchlist groups & color flags", icon: List },
  { id: "data_window", label: "Data Window", title: "Live crosshair OHLCV & indicator values", icon: Database },
  { id: "alerts", label: "Alerts", title: "24/7 alerts monitor drawer", icon: Bell },
  { id: "news", label: "News", title: "News feed for watchlist & active symbol", icon: Newspaper },
  { id: "calendar", label: "Calendar", title: "Earnings & ex-dividend calendar", icon: CalendarDays },
  { id: "screener", label: "Screener", title: "Market screener & top movers", icon: Filter },
  { id: "notes", label: "Notes", title: "Symbol trading journal & notes", icon: StickyNote },
  { id: "heatmap", label: "Heatmap", title: "Market heatmap (Treemap)", icon: LayoutGrid },
  { id: "fundamentals", label: "Financials", title: "Financial statements & analyst ratings", icon: BarChart3 },
  { id: "objects", label: "Object Tree", title: "Drawings & indicators tree", icon: Layers },
];

export function RightIconRail() {
  const pane = useActivePane();
  const { rightPanelTab, rightDrawerOpen, alerts, toggleRightPanelTab, setRightDrawerOpen, setHeatmapFullscreen } = useAppStore(
    useShallow((s) => ({
      rightPanelTab: s.rightPanelTab, rightDrawerOpen: s.rightDrawerOpen, alerts: s.alerts,
      toggleRightPanelTab: s.toggleRightPanelTab, setRightDrawerOpen: s.setRightDrawerOpen, setHeatmapFullscreen: s.setHeatmapFullscreen,
    }))
  );
  const activeAlertCount = alerts.filter((a) => a.status === "active").length;
  const drawingCount = pane.drawings.length;

  return (
    <nav aria-label="Right utility rail" className="hidden lg:flex w-[42px] shrink-0 flex-col items-center justify-between py-1.5 border-l border-[var(--tv-border)] bg-[var(--tv-panel)] select-none z-30">
      <div className="flex flex-col items-center gap-1 w-full px-1">
        {RIGHT_RAIL_ITEMS.map((item) => {
          const active = rightDrawerOpen && rightPanelTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => toggleRightPanelTab(item.id)}
              aria-label={item.label}
              data-testid={`right-rail-${item.id}`}
              className={`group relative w-8 h-8 rounded flex items-center justify-center cursor-pointer transition ${active ? "bg-[var(--tv-accent)] text-white shadow-sm" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)]"}`}
            >
              <item.icon className="w-4 h-4" />
              {item.id === "alerts" && activeAlertCount > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-[#f59e0b] text-black text-[8px] font-bold flex items-center justify-center">{activeAlertCount > 9 ? "9+" : activeAlertCount}</span>}
              {item.id === "objects" && drawingCount > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-[var(--tv-bg)] border border-[var(--tv-border)] text-[var(--tv-text)] text-[8px] font-mono flex items-center justify-center">{drawingCount > 9 ? "9+" : drawingCount}</span>}
              <span
                role="tooltip"
                className="pointer-events-none absolute right-full mr-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-md border border-[var(--tv-border)] bg-[var(--tv-panel)]/95 text-[11px] text-[var(--tv-text)] shadow-xl whitespace-nowrap opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-100"
              >
                <strong className="font-semibold text-[var(--tv-accent)]">{item.label}</strong>
                <span className="text-[var(--tv-text-muted)]"> · {item.title}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-col items-center gap-1 w-full px-1 pt-2 border-t border-[var(--tv-border)]/70">
        <button
          onClick={() => setHeatmapFullscreen(true)}
          aria-label="Fullscreen Market Heatmap"
          className="group relative w-8 h-8 rounded flex items-center justify-center text-[#26a69a] hover:bg-[var(--tv-panel-hover)] cursor-pointer transition"
        >
          <Maximize2 className="w-4 h-4" />
          <span
            role="tooltip"
            className="pointer-events-none absolute right-full mr-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-md border border-[var(--tv-border)] bg-[var(--tv-panel)]/95 text-[11px] text-[var(--tv-text)] shadow-xl whitespace-nowrap opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-100"
          >
            <strong className="font-semibold text-[#26a69a]">Fullscreen Heatmap</strong>
            <span className="text-[var(--tv-text-muted)]"> · Open fullscreen market heatmap workspace</span>
          </span>
        </button>
        <button
          onClick={() => setRightDrawerOpen(!rightDrawerOpen)}
          aria-label={rightDrawerOpen ? "Collapse right panel" : "Expand right panel"}
          data-testid="right-drawer-toggle"
          className="group relative w-8 h-8 rounded flex items-center justify-center text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] hover:bg-[var(--tv-panel-hover)] cursor-pointer transition"
        >
          {rightDrawerOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          <span
            role="tooltip"
            className="pointer-events-none absolute right-full mr-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-md border border-[var(--tv-border)] bg-[var(--tv-panel)]/95 text-[11px] text-[var(--tv-text)] shadow-xl whitespace-nowrap opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-100"
          >
            <strong className="font-semibold text-[var(--tv-text)]">{rightDrawerOpen ? "Collapse Panel" : "Expand Panel"}</strong>
            <span className="text-[var(--tv-text-muted)]"> · {rightDrawerOpen ? "Hide right drawer" : "Show right drawer"}</span>
          </span>
        </button>
      </div>
    </nav>
  );
}
