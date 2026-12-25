import {
  BarChart3, Bell, Bot, CandlestickChart, Code2, Crosshair, Eye, EyeOff, FlaskConical, Infinity as InfinityIcon,
  Layers, List, Lock, Magnet, PenTool, Redo2, Ruler, Trash2, TrendingUp, Undo2, Unlock, X, ZoomIn,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import { AlertCenterPanel } from "./AlertCenterPanel";
import { BacktestLabPanel } from "./BacktestLabPanel";
import { TOOL_GROUPS } from "./LeftDrawingBar";
import { PaperTradingPanel } from "./PaperTradingPanel";
import { PineEditorPanel } from "./PineEditorPanel";
import { RightWatchlistPanel } from "./RightWatchlistPanel";

const MARKET_TABS = [
  ["heatmap", "Heatmap"], ["screener", "Screener"], ["data_window", "Data Window"], ["fundamentals", "Financials"],
  ["news", "News"], ["calendar", "Calendar"], ["notes", "Notes"], ["alerts", "Alerts"],
] as const;

const QUANT_TABS = [
  { id: "pine", icon: Code2, label: "Pine Script" },
  { id: "backtest", icon: FlaskConical, label: "Backtest" },
  { id: "alerts", icon: Bell, label: "24/7 Alerts" },
  { id: "paper", icon: TrendingUp, label: "Paper Trade" },
] as const;

export function MobileBottomNav() {
  const pane = useActivePane();
  const {
    mobileSheet, bottomDrawerOpen, bottomTab, activeTool, magnetMode, stayInDrawingMode,
    allDrawingsLocked, allDrawingsVisible, drawingUndoStack, drawingRedoStack, selectedDrawingId, rightPanelTab,
    setMobileSheet, setBottomDrawer, setQuantFullscreen, setActiveTool, cycleMagnetMode, toggleStayInDrawingMode,
    toggleAllDrawingsLocked, toggleAllDrawingsVisible, undoDrawing, redoDrawing,
    deleteDrawing, clearPaneDrawings, setRightPanelTab,
  } = useAppStore(
    useShallow((s) => ({
      mobileSheet: s.mobileSheet, bottomDrawerOpen: s.bottomDrawerOpen, bottomTab: s.bottomTab,
      activeTool: s.activeTool, magnetMode: s.magnetMode, stayInDrawingMode: s.stayInDrawingMode,
      allDrawingsLocked: s.allDrawingsLocked, allDrawingsVisible: s.allDrawingsVisible,
      drawingUndoStack: s.drawingUndoStack, drawingRedoStack: s.drawingRedoStack,
      selectedDrawingId: s.selectedDrawingId, rightPanelTab: s.rightPanelTab,
      setMobileSheet: s.setMobileSheet, setBottomDrawer: s.setBottomDrawer, setQuantFullscreen: s.setQuantFullscreen, setActiveTool: s.setActiveTool,
      cycleMagnetMode: s.cycleMagnetMode, toggleStayInDrawingMode: s.toggleStayInDrawingMode,
      toggleAllDrawingsLocked: s.toggleAllDrawingsLocked, toggleAllDrawingsVisible: s.toggleAllDrawingsVisible,
      undoDrawing: s.undoDrawing, redoDrawing: s.redoDrawing, deleteDrawing: s.deleteDrawing,
      clearPaneDrawings: s.clearPaneDrawings, setRightPanelTab: s.setRightPanelTab,
    }))
  );

  const closeAll = () => { setMobileSheet("none"); setBottomDrawer(false); };
  const isRightSheetOpen = ["watchlist", "market", "fundamentals", "objects"].includes(mobileSheet);
  const rightSheetTitle = mobileSheet === "watchlist" ? "Watchlist & Groups"
    : mobileSheet === "market" ? "Market & Tools"
    : mobileSheet === "fundamentals" ? `${pane.symbol} Financials`
    : `Object Tree (${pane.drawings.length})`;
  const magnetBadge = magnetMode === "strong" ? "Strong" : magnetMode === "weak" ? "Weak" : "Off";
  const isMarketTab = mobileSheet === "market" || mobileSheet === "fundamentals" || mobileSheet === "objects";

  return (
    <div className="lg:hidden">
      {isRightSheetOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[1px]" onClick={closeAll}>
          <div className="w-full h-[80dvh] rounded-t-2xl border-t border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl flex flex-col overflow-hidden safe-pb" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-2.5 border-b border-[var(--tv-border)] flex items-center justify-between shrink-0">
              <span className="text-sm font-semibold text-[var(--tv-text)]">{rightSheetTitle}</span>
              <button onClick={closeAll} aria-label="Close panel" className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {mobileSheet === "market" && (
              <div className="px-2 py-1.5 border-b border-[var(--tv-border)] flex items-center gap-1 overflow-x-auto no-scrollbar text-[11px] bg-[var(--tv-bg)]/50 shrink-0">
                {[...MARKET_TABS, ["objects", `Objects (${pane.drawings.length})`] as const].map(([id, lbl]) => (
                  <button key={id} onClick={() => setRightPanelTab(id)} className={`px-2.5 py-1 rounded shrink-0 cursor-pointer transition ${rightPanelTab === id ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] bg-[var(--tv-panel)] border border-[var(--tv-border)]"}`}>{lbl}</button>
                ))}
              </div>
            )}
            <RightWatchlistPanel embedded onSelectSymbol={() => setMobileSheet("none")} />
          </div>
        </div>
      )}

      {mobileSheet === "drawing" && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[1px]" onClick={closeAll}>
          <div className="w-full max-h-[78dvh] rounded-t-2xl border-t border-[var(--tv-border)] bg-[var(--tv-panel)] shadow-2xl flex flex-col overflow-hidden safe-pb" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-2.5 border-b border-[var(--tv-border)] flex items-center justify-between shrink-0">
              <span className="text-sm font-semibold text-[var(--tv-text)]">Drawing Tools</span>
              <button onClick={closeAll} aria-label="Close drawing panel" className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="px-3 py-2 border-b border-[var(--tv-border)] grid grid-cols-5 gap-1.5 text-[11px] shrink-0">
              {([["crosshair", Crosshair, "Cross"], ["measure", Ruler, "Measure"], ["zoom_box", ZoomIn, "Zoom"]] as const).map(([t, Icon, lbl]) => (
                <button key={t} onClick={() => { setActiveTool(t); setMobileSheet("none"); }} className={`flex flex-col items-center justify-center gap-1 py-2 rounded border cursor-pointer ${activeTool === t ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}>
                  <Icon className="w-4 h-4" /><span>{lbl}</span>
                </button>
              ))}
              <button onClick={cycleMagnetMode} className={`flex flex-col items-center justify-center gap-1 py-2 rounded border cursor-pointer ${magnetMode !== "off" ? "border-[var(--tv-accent)] text-[var(--tv-accent)] bg-[#2962ff1a]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}><Magnet className="w-4 h-4" /><span>{magnetBadge}</span></button>
              <button onClick={() => setMobileSheet("objects")} className="flex flex-col items-center justify-center gap-1 py-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] cursor-pointer"><Layers className="w-4 h-4" /><span>Obj({pane.drawings.length})</span></button>
            </div>
            <div className="px-3 py-1.5 border-b border-[var(--tv-border)] grid grid-cols-5 gap-1.5 text-[11px] shrink-0 bg-[var(--tv-bg)]/40">
              <button onClick={toggleStayInDrawingMode} className={`flex items-center justify-center gap-1 py-1.5 rounded border cursor-pointer ${stayInDrawingMode ? "border-[var(--tv-accent)] text-[var(--tv-accent)] bg-[#2962ff1a]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}><InfinityIcon className="w-3.5 h-3.5" /><span>Stay</span></button>
              <button onClick={toggleAllDrawingsLocked} className={`flex items-center justify-center gap-1 py-1.5 rounded border cursor-pointer ${allDrawingsLocked ? "border-[#f59e0b] text-[#f59e0b] bg-[#f59e0b1a]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}>{allDrawingsLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}<span>{allDrawingsLocked ? "Locked" : "Lock"}</span></button>
              <button onClick={toggleAllDrawingsVisible} className={`flex items-center justify-center gap-1 py-1.5 rounded border cursor-pointer ${!allDrawingsVisible ? "border-[#f59e0b] text-[#f59e0b] bg-[#f59e0b1a]" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)]"}`}>{allDrawingsVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}<span>{allDrawingsVisible ? "Hide" : "Show"}</span></button>
              <button disabled={!drawingUndoStack.length} onClick={() => void undoDrawing()} className="flex items-center justify-center gap-1 py-1.5 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] disabled:opacity-35 cursor-pointer"><Undo2 className="w-3.5 h-3.5" /><span>Undo</span></button>
              <button disabled={!drawingRedoStack.length} onClick={() => void redoDrawing()} className="flex items-center justify-center gap-1 py-1.5 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] disabled:opacity-35 cursor-pointer"><Redo2 className="w-3.5 h-3.5" /><span>Redo</span></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
              {TOOL_GROUPS.map((g) => (
                <div key={g.key} className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--tv-text-muted)]"><g.icon className="w-3.5 h-3.5" /><span>{g.title}</span></div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {g.items.map((it) => (
                      <button key={it.id} onClick={() => { setActiveTool(it.id); setMobileSheet("none"); }} className={`px-3 py-2.5 rounded border text-left cursor-pointer transition ${activeTool === it.id ? "bg-[var(--tv-accent)] text-white border-[var(--tv-accent)] font-medium" : "border-[var(--tv-border)] bg-[var(--tv-bg)] text-[var(--tv-text)] active:bg-[var(--tv-panel-hover)]"}`}>{it.label}</button>
                    ))}
                  </div>
                </div>
              ))}
              {(selectedDrawingId || pane.drawings.length > 0) && (
                <div className="pt-2 border-t border-[var(--tv-border)]">
                  <button onClick={() => { if (selectedDrawingId) void deleteDrawing(selectedDrawingId); else if (pane.drawings.length && window.confirm(`Clear all ${pane.drawings.length} drawings on ${pane.symbol}?`)) void clearPaneDrawings(pane.id); }} className="w-full py-2.5 rounded border border-[#ef5350]/40 bg-[#ef5350]/10 text-[#ef5350] flex items-center justify-center gap-1.5 cursor-pointer">
                    <Trash2 className="w-4 h-4" /><span>{selectedDrawingId ? "Delete selected drawing" : `Clear all ${pane.drawings.length} drawings on ${pane.symbol}`}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {bottomDrawerOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[1px]" onClick={closeAll}>
          <div className="w-full h-[84dvh] rounded-t-2xl border-t border-[var(--tv-border)] bg-[var(--tv-bg)] shadow-2xl flex flex-col overflow-hidden safe-pb" onClick={(e) => e.stopPropagation()}>
            <div className="px-3 py-2 border-b border-[var(--tv-border)] bg-[var(--tv-panel)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar text-[11px]">
                <button onClick={() => { closeAll(); setQuantFullscreen(true); }} className="flex items-center gap-1 px-2 py-1 rounded shrink-0 cursor-pointer bg-[#26a69a]/15 text-[#26a69a] font-medium">
                  <Bot className="w-3.5 h-3.5" /><span>OKX Quant</span>
                </button>
                {QUANT_TABS.map((tab) => (
                  <button key={tab.id} onClick={() => setBottomDrawer(true, tab.id)} className={`flex items-center gap-1 px-2 py-1 rounded shrink-0 cursor-pointer transition ${bottomTab === tab.id ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}>
                    <tab.icon className="w-3.5 h-3.5" /><span>{tab.label}</span>
                  </button>
                ))}
              </div>
              <button onClick={closeAll} aria-label="Close quant panel" className="p-1.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] shrink-0 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 min-h-0 p-2.5 flex flex-col overflow-hidden">
              {bottomTab === "pine" && <PineEditorPanel />}
              {bottomTab === "backtest" && <BacktestLabPanel />}
              {bottomTab === "alerts" && <AlertCenterPanel />}
              {bottomTab === "paper" && <PaperTradingPanel />}
            </div>
          </div>
        </div>
      )}

      <nav aria-label="Mobile navigation" className="shrink-0 grid grid-cols-5 border-t border-[var(--tv-border)] bg-[var(--tv-panel)] z-40 safe-pb text-[11px]">
        <button onClick={closeAll} className={`h-12 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition ${mobileSheet === "none" && !bottomDrawerOpen ? "text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text-muted)]"}`}><CandlestickChart className="w-4 h-4" /><span>Chart</span></button>
        <button onClick={() => setMobileSheet(mobileSheet === "watchlist" ? "none" : "watchlist")} className={`h-12 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition ${mobileSheet === "watchlist" ? "text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text-muted)]"}`}><List className="w-4 h-4" /><span>Watchlist</span></button>
        <button onClick={() => setMobileSheet(mobileSheet === "drawing" ? "none" : "drawing")} className={`relative h-12 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition ${mobileSheet === "drawing" || activeTool !== "crosshair" ? "text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text-muted)]"}`}>
          <PenTool className="w-4 h-4" /><span>Draw</span>
          {activeTool !== "crosshair" && <span className="absolute top-2 right-[28%] w-1.5 h-1.5 rounded-full bg-[var(--tv-accent)]" />}
        </button>
        <button onClick={() => setMobileSheet(isMarketTab ? "none" : "market")} className={`h-12 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition ${isMarketTab ? "text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text-muted)]"}`}><BarChart3 className="w-4 h-4" /><span>Market</span></button>
        <button onClick={() => setBottomDrawer(!bottomDrawerOpen)} className={`h-12 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition ${bottomDrawerOpen ? "text-[var(--tv-accent)] font-semibold" : "text-[var(--tv-text-muted)]"}`}><FlaskConical className="w-4 h-4" /><span>Quant</span></button>
      </nav>
    </div>
  );
}
