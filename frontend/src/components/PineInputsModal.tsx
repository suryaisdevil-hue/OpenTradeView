import { RotateCcw, Settings } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../store/useAppStore";
import type { PineInputMeta } from "../types/market";
import { localizePineGroup, localizePineInput, localizePineOption, localizePineScriptTitle } from "../utils/pineInputI18n";
import { extractPineInputs } from "../utils/pineRunner";
import { ModalShell } from "./ui/Primitives";

const COMMON_TF = [
  { label: "Chart", value: "" }, { label: "1m", value: "1" }, { label: "5m", value: "5" },
  { label: "15m", value: "15" }, { label: "30m", value: "30" }, { label: "1h (60)", value: "60" },
  { label: "4h (240)", value: "240" }, { label: "Daily (D)", value: "D" }, { label: "Weekly (W)", value: "W" },
];

export function PineInputsModal() {
  const { editingInputsScriptId, scripts, mountedScripts, setEditingInputsScriptId, updateScriptInputs, saveScript } = useAppStore(
    useShallow((s) => ({
      editingInputsScriptId: s.editingInputsScriptId, scripts: s.scripts, mountedScripts: s.mountedScripts,
      setEditingInputsScriptId: s.setEditingInputsScriptId, updateScriptInputs: s.updateScriptInputs, saveScript: s.saveScript,
    }))
  );

  const targetMounted = mountedScripts.find((m) => m.id === editingInputsScriptId) ?? null;
  const targetSaved = scripts.find((s) => s.id === editingInputsScriptId) ?? null;
  const scriptName = targetMounted?.name ?? targetSaved?.name ?? "Pine Script Inputs";
  const metas = useMemo<PineInputMeta[]>(() => targetMounted?.inputMetas.length ? targetMounted.inputMetas : targetSaved ? extractPineInputs(targetSaved.code) : [], [targetMounted, targetSaved]);

  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!editingInputsScriptId) return;
    const base = targetMounted?.inputs ?? targetSaved?.inputs ?? {};
    const init: Record<string, unknown> = {};
    for (const m of metas) {
      const k = m.title || m.name || m.id;
      init[k] = k in base ? base[k] : m.varId && m.varId in base ? base[m.varId] : m.defval;
    }
    setDraft(init); setErrMsg(null);
  }, [editingInputsScriptId, metas, targetMounted?.inputs, targetSaved?.inputs]);

  if (!editingInputsScriptId) return null;

  const groups = new Map<string, PineInputMeta[]>();
  for (const m of metas) {
    const g = m.group?.trim() || "General";
    groups.set(g, [...(groups.get(g) ?? []), m]);
  }

  const handleApply = async () => {
    setSaving(true); setErrMsg(null);
    try {
      const payload: Record<string, unknown> = {};
      for (const m of metas) {
        const k = m.title || m.name || m.id;
        let v = draft[k];
        if (m.type === "int") { const n = parseInt(String(v), 10); v = Number.isFinite(n) ? n : m.defval; }
        else if (m.type === "float") { const n = parseFloat(String(v)); v = Number.isFinite(n) ? n : m.defval; }
        else if (m.type === "bool") v = Boolean(v);
        payload[k] = v;
      }
      if (targetMounted) await updateScriptInputs(editingInputsScriptId, payload);
      else if (targetSaved) await saveScript(targetSaved.id, { inputs: payload });
      setEditingInputsScriptId(null);
    } catch (e) { setErrMsg(e instanceof Error ? e.message : "Failed to apply inputs"); }
    finally { setSaving(false); }
  };

  const resetAll = () => {
    const d: Record<string, unknown> = {};
    for (const m of metas) d[m.title || m.name || m.id] = m.defval;
    setDraft(d);
  };

  const setVal = (k: string, v: unknown) => setDraft((p) => ({ ...p, [k]: v }));

  return (
    <ModalShell
      onClose={() => setEditingInputsScriptId(null)}
      maxWidth="max-w-xl"
      title={<><Settings className="w-4 h-4 text-[var(--tv-accent)] shrink-0" /><span className="truncate">{localizePineScriptTitle(scriptName)} — Settings</span></>}
      footer={
        <div className="flex items-center justify-between gap-2 text-xs">
          <button type="button" onClick={resetAll} className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer"><RotateCcw className="w-3.5 h-3.5" /><span>Reset Defaults</span></button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setEditingInputsScriptId(null)} className="px-3 py-1.5 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer">Cancel</button>
            <button type="button" disabled={saving || !metas.length} onClick={() => void handleApply()} className="px-3.5 py-1.5 rounded bg-[var(--tv-accent)] text-white font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer">{saving ? "Recalculating..." : "Apply & Recalculate"}</button>
          </div>
        </div>
      }
    >
      <div className="p-4 space-y-4 text-xs">
        {errMsg && <div className="p-2.5 rounded bg-[#ef5350]/15 text-[#ef5350] text-[11px]">{errMsg}</div>}
        {!metas.length ? <div className="py-8 text-center text-[var(--tv-text-muted)]">This script defines no configurable `input.*` parameters.</div> : (
          Array.from(groups.entries()).map(([gName, items]) => (
            <div key={gName} className="space-y-2">
              <div className="text-[11px] font-semibold tracking-wide text-[var(--tv-accent)] border-b border-[var(--tv-border)]/60 pb-1">{localizePineGroup(gName)}</div>
              <div className="space-y-2">
                {items.map((m) => {
                  const key = m.title || m.name || m.id, val = draft[key] ?? m.defval, loc = localizePineInput(m);
                  const cls = "w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs text-[var(--tv-text)] outline-none focus:border-[var(--tv-accent)]";
                  return (
                    <div key={`${gName}-${m.id}-${key}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 py-1">
                      <div className="min-w-0 flex-1">
                        <div className="text-[var(--tv-text)] font-medium">{loc.label}</div>
                        {loc.tooltip && <div className="text-[10px] text-[var(--tv-text-muted)] leading-snug mt-0.5">{loc.tooltip}</div>}
                      </div>
                      <div className="w-full sm:w-48 shrink-0 flex items-center justify-end">
                        {m.type === "bool" ? (
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={Boolean(val)} onChange={(e) => setVal(key, e.target.checked)} className="w-4 h-4 accent-[var(--tv-accent)]" />
                            <span className="text-[11px] text-[var(--tv-text-muted)]">{Boolean(val) ? "On" : "Off"}</span>
                          </label>
                        ) : m.options?.length ? (
                          <select value={String(val ?? "")} onChange={(e) => setVal(key, e.target.value)} className={cls}>
                            {m.options.map((o) => <option key={String(o)} value={String(o)}>{localizePineOption(o)}</option>)}
                          </select>
                        ) : m.type === "timeframe" ? (
                          <div className="flex gap-1 w-full">
                            <select value={COMMON_TF.some((t) => t.value === String(val ?? "")) ? String(val ?? "") : "__custom__"} onChange={(e) => { if (e.target.value !== "__custom__") setVal(key, e.target.value); }} className="flex-1 px-2 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs text-[var(--tv-text)] outline-none">
                              {COMMON_TF.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                              {!COMMON_TF.some((t) => t.value === String(val ?? "")) && <option value="__custom__">{String(val)}</option>}
                            </select>
                            <input value={String(val ?? "")} onChange={(e) => setVal(key, e.target.value)} className="w-16 px-2 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs font-mono text-[var(--tv-text)] outline-none" placeholder="240" />
                          </div>
                        ) : m.type === "color" ? (
                          <input type="color" value={String(val || "#2962ff").slice(0, 7)} onChange={(e) => setVal(key, e.target.value)} className="w-12 h-7 rounded bg-transparent border border-[var(--tv-border)] cursor-pointer" />
                        ) : (
                          <input type={m.type === "int" || m.type === "float" ? "number" : "text"} min={m.minval} max={m.maxval} step={m.type === "int" || m.type === "float" ? (m.step ?? (m.type === "int" ? 1 : 0.1)) : undefined} value={String(val ?? "")} onChange={(e) => setVal(key, e.target.value)} className={`${cls} ${m.type === "int" || m.type === "float" ? "font-mono" : ""}`} />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </ModalShell>
  );
}
