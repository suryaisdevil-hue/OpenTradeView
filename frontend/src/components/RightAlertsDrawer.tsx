import { Bell, ExternalLink, Pause, Play, Plus, Trash2, Zap } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../store/useAppStore";
import { formatUnixTime } from "../utils/time";

export function RightAlertsDrawer({ onSelectSymbol }: { onSelectSymbol?: () => void } = {}) {
  const { alerts, alertLogs, timezone, setSymbol, openAlertCreator, updateAlert, deleteAlert, evaluateAlertNow, setBottomDrawer, showToast } = useAppStore(
    useShallow((s) => ({
      alerts: s.alerts, alertLogs: s.alertLogs, timezone: s.timezone, setSymbol: s.setSymbol,
      openAlertCreator: s.openAlertCreator, updateAlert: s.updateAlert, deleteAlert: s.deleteAlert,
      evaluateAlertNow: s.evaluateAlertNow, setBottomDrawer: s.setBottomDrawer, showToast: s.showToast,
    }))
  );

  return (
    <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-1">
        <button onClick={() => openAlertCreator()} className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[var(--tv-accent)] text-white font-medium cursor-pointer hover:opacity-90"><Plus className="w-3.5 h-3.5" /><span>New Alert</span></button>
        <button onClick={() => setBottomDrawer(true, "alerts")} className="flex items-center gap-1 px-2 py-1.5 rounded border border-[var(--tv-border)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Open full 24/7 Alerts Center"><ExternalLink className="w-3 h-3" /><span>Full Center</span></button>
      </div>

      <div>
        <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--tv-text-muted)]">Alert Rules ({alerts.length})</div>
        {!alerts.length ? <div className="p-4 text-center text-[11px] text-[var(--tv-text-muted)] border border-dashed border-[var(--tv-border)] rounded">No alert rules yet. Click "New Alert" above to add 24/7 monitoring.</div> : (
          <div className="space-y-1.5">
            {alerts.map((al) => {
              const cls = al.status === "active" ? "text-[#26a69a] border-[#26a69a]/40 bg-[#26a69a]/10"
                : al.status === "triggered" ? "text-[#f59e0b] border-[#f59e0b]/40 bg-[#f59e0b]/10"
                : "text-[var(--tv-text-muted)] border-[var(--tv-border)] bg-[var(--tv-bg)]";
              return (
                <div key={al.id} className="p-2 rounded border border-[var(--tv-border)] bg-[var(--tv-bg)]/50 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <button onClick={() => { setSymbol(al.symbol); onSelectSymbol?.(); }} className="font-semibold text-[var(--tv-text)] hover:text-[var(--tv-accent)] cursor-pointer">{al.symbol} · {al.interval}</button>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] border ${cls}`}>{al.status === "active" ? "Active" : al.status === "triggered" ? "Triggered" : "Paused"}</span>
                  </div>
                  <div className="text-[11px] text-[var(--tv-text-muted)] truncate">Condition: {al.condition.kind} @ {al.condition.value}{al.condition.note ? ` · ${al.condition.note}` : ""}</div>
                  <div className="flex items-center justify-end gap-1 pt-0.5">
                    <button onClick={() => void evaluateAlertNow(al.id).then((r) => showToast(r.triggered ? `Alert triggered: ${r.detail}` : `Check complete: ${r.detail}`))} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-accent)] cursor-pointer" title="Evaluate now"><Zap className="w-3.5 h-3.5" /></button>
                    <button onClick={() => void updateAlert(al.id, { status: al.status === "active" ? "paused" : "active" })} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer" title={al.status === "active" ? "Pause alert" : "Resume alert"}>{al.status === "active" ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}</button>
                    <button onClick={() => void deleteAlert(al.id)} className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[#ef5350] cursor-pointer" title="Delete alert"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--tv-text-muted)]">Recent Triggers ({alertLogs.length})</div>
        {!alertLogs.length ? <div className="px-2 py-2.5 text-[11px] text-[var(--tv-text-muted)] border border-dashed border-[var(--tv-border)] rounded">No trigger history yet</div> : (
          <div className="space-y-1">
            {alertLogs.slice(0, 12).map((log) => (
              <div key={log.id} className="p-2 rounded border border-[var(--tv-border)]/70 bg-[var(--tv-bg)]/30">
                <div className="flex items-center justify-between text-[10px] text-[var(--tv-text-muted)]">
                  <span className="flex items-center gap-1 font-semibold text-[#f59e0b]"><Bell className="w-3 h-3" />{log.symbol}</span>
                  <span className="font-mono">{formatUnixTime(log.triggered_at, timezone, true)}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--tv-text)]">{log.message}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
