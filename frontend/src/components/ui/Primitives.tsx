import type { ReactNode } from "react";
import { X } from "lucide-react";

export function ModalShell({
  open = true,
  onClose,
  title,
  maxWidth = "max-w-lg",
  zIndex = "z-50",
  headerRight,
  footer,
  children,
}: {
  open?: boolean;
  onClose: () => void;
  title: ReactNode;
  maxWidth?: string;
  zIndex?: string;
  headerRight?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className={`fixed inset-0 ${zIndex} flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-3`}
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} max-h-[88vh] flex flex-col rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] text-[var(--tv-text)] shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--tv-border)] shrink-0">
          <div className="font-semibold text-sm flex items-center gap-2 min-w-0">{title}</div>
          <div className="flex items-center gap-2 shrink-0">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-4 py-2.5 border-t border-[var(--tv-border)] bg-[var(--tv-bg)]/40 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function PanelHeader({
  title,
  right,
  onClose,
}: {
  title: ReactNode;
  right?: ReactNode;
  onClose?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--tv-border)] shrink-0">
      <div className="text-xs font-semibold text-[var(--tv-text)] flex items-center gap-1.5 min-w-0">{title}</div>
      <div className="flex items-center gap-1 shrink-0">
        {right}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ text, className = "py-8" }: { text: string; className?: string }) {
  return <div className={`text-center text-xs text-[var(--tv-text-muted)] ${className}`}>{text}</div>;
}

export function TabPills<T extends string>({
  tabs,
  value,
  onChange,
  className = "",
}: {
  tabs: ReadonlyArray<{ id: T; label: ReactNode }>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
            value === t.id
              ? "bg-[var(--tv-accent)] text-white"
              : "text-[var(--tv-text-muted)] hover:bg-[var(--tv-panel-hover)] hover:text-[var(--tv-text)]"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
