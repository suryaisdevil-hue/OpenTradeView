import { BellRing, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../store/useAppStore";
import { formatUnixTime } from "../utils/time";

export function AlertToastStack() {
  const { alertToasts, dismissAlertToast, timezone } = useAppStore(
    useShallow((s) => ({ alertToasts: s.alertToasts, dismissAlertToast: s.dismissAlertToast, timezone: s.timezone }))
  );
  if (!alertToasts.length) return null;

  return (
    <div className="fixed top-14 left-3 right-3 sm:left-auto sm:right-4 z-50 sm:w-80 space-y-2 pointer-events-none">
      {alertToasts.map((t) => (
        <div key={t.id} className="pointer-events-auto rounded-lg border border-[var(--tv-accent)] bg-[var(--tv-panel)]/95 backdrop-blur shadow-2xl p-3 space-y-1 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--tv-accent)]"><BellRing className="w-4 h-4 animate-bounce" /><span>{t.symbol} · {t.interval} Alert Triggered</span></div>
            <button onClick={() => dismissAlertToast(t.id)} className="p-0.5 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer"><X className="w-3.5 h-3.5" /></button>
          </div>
          <div className="text-[var(--tv-text)] leading-snug">{t.message}</div>
          <div className="text-[10px] font-mono text-[var(--tv-text-muted)]">{formatUnixTime(t.triggered_at, timezone, true)}</div>
        </div>
      ))}
    </div>
  );
}
