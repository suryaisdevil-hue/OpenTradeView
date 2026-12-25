import { Check, Copy, Eye, EyeOff, FileUp, Layers, Play, Plus, Save, Settings, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useActivePane, useAppStore } from "../store/useAppStore";
import type { MountedScriptOverlay } from "../types/market";

const DEFAULT_PINE = `//@version=5\nindicator("Custom Dual EMA", overlay=true)\nfast = ta.ema(close, 12)\nslow = ta.ema(close, 26)\nplot(fast, title="EMA 12", color=color.orange)\nplot(slow, title="EMA 26", color=color.blue)\n`;

export function PineEditorPanel() {
  const pane = useActivePane();
  const {
    scripts, activeScriptId, mountedScripts, loadScripts, createScript, saveScript, deleteScript,
    setActiveScriptId, setPineImportModalOpen, setEditingInputsScriptId, mountScript, unmountScript,
    toggleMountedScriptVisible, importPineFromFile,
  } = useAppStore(
    useShallow((s) => ({
      scripts: s.scripts, activeScriptId: s.activeScriptId, mountedScripts: s.mountedScripts,
      loadScripts: s.loadScripts, createScript: s.createScript, saveScript: s.saveScript,
      deleteScript: s.deleteScript, setActiveScriptId: s.setActiveScriptId,
      setPineImportModalOpen: s.setPineImportModalOpen, setEditingInputsScriptId: s.setEditingInputsScriptId,
      mountScript: s.mountScript, unmountScript: s.unmountScript,
      toggleMountedScriptVisible: s.toggleMountedScriptVisible, importPineFromFile: s.importPineFromFile,
    }))
  );

  const pineScripts = scripts.filter((s) => s.engine === "pine");
  const selected = pineScripts.find((s) => s.id === activeScriptId) ?? pineScripts[0] ?? null;
  const selectedMounted = selected ? mountedScripts.find((m) => m.id === selected.id || m.scriptId === selected.id) ?? null : null;

  const [name, setName] = useState("");
  const [code, setCode] = useState(DEFAULT_PINE);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<MountedScriptOverlay | null>(null);
  const [mobileSection, setMobileSection] = useState<"editor" | "library" | "console">("editor");

  useEffect(() => { if (!scripts.length) void loadScripts(); }, [scripts.length, loadScripts]);
  useEffect(() => { if (selected) { setName(selected.name); setCode(selected.code); } }, [selected?.id, selected?.code, selected?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeResult = selectedMounted ?? lastResult;
  const saveOrCreate = async () => {
    const clean = name.trim() || "Untitled Pine Script";
    if (selected && selected.engine === "pine") { await saveScript(selected.id, { name: clean, code }); return { id: selected.id, clean, created: false }; }
    const created = await createScript(clean, "pine", code);
    setActiveScriptId(created.id);
    return { id: created.id, clean, created: true };
  };

  const handleRunAndMount = async () => {
    setRunning(true); setErrorMsg(null); setStatusMsg(null);
    try {
      const { id, clean } = await saveOrCreate();
      const mounted = await mountScript(id, { code, name: clean, inputs: selected?.inputs ?? {} });
      if (mounted) {
        setLastResult(mounted);
        const vp = mounted.plots.filter((p) => p.display !== "data_window" && p.display !== "none").length;
        setStatusMsg(`Mounted "${mounted.shortTitle || mounted.name}": ${vp} plots · ${mounted.fills.length} fills · ${mounted.shapes.length + mounted.markers.length} signals · ${mounted.labels.length} labels · ${mounted.tables.length} tables`);
      }
    } catch (e) { setErrorMsg(e instanceof Error ? e.message : "Failed to compile or run Pine script"); }
    finally { setRunning(false); }
  };

  const handleSave = async () => {
    setErrorMsg(null);
    const { clean, created } = await saveOrCreate();
    setStatusMsg(`${created ? "Created and saved" : "Saved"} "${clean}"`);
  };

  const handleNew = async () => {
    const c = await createScript(`Pine Script ${pineScripts.length + 1}`, "pine", DEFAULT_PINE);
    setActiveScriptId(c.id); setName(c.name); setCode(c.code);
  };

  const consolePlots = activeResult?.plots ?? [];

  return (
    <div
      className="relative flex-1 min-h-0 flex flex-col lg:flex-row gap-2 text-xs overflow-hidden"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragActive(true); } }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        setDragActive(false);
        const f = e.dataTransfer.files?.[0];
        if (f && /\.(pine|txt|pinescript)$/i.test(f.name)) {
          e.preventDefault();
          void importPineFromFile(f).then((c) => { setActiveScriptId(c.id); setStatusMsg(`Imported and mounted "${c.name}"`); });
        }
      }}
    >
      {dragActive && <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded border-2 border-dashed border-[var(--tv-accent)] bg-[#2962ff1a] text-sm font-medium">Drop file to import .pine script and overlay on chart</div>}

      <div className="flex lg:hidden items-center gap-1 shrink-0 bg-[var(--tv-panel)] p-1 rounded border border-[var(--tv-border)]">
        {([["editor", "Editor"], ["library", `Library (${pineScripts.length})`], ["console", `Mounted (${mountedScripts.length})`]] as const).map(([id, lbl]) => (
          <button key={id} onClick={() => setMobileSection(id)} className={`flex-1 py-1.5 rounded text-[11px] cursor-pointer transition ${mobileSection === id ? "bg-[var(--tv-accent)] text-white font-medium" : "text-[var(--tv-text-muted)]"}`}>{lbl}</button>
        ))}
      </div>

      <div className={`${mobileSection === "library" ? "flex flex-1" : "hidden"} lg:flex lg:flex-none lg:w-56 shrink-0 border border-[var(--tv-border)] rounded bg-[var(--tv-panel)] flex-col overflow-hidden`}>
        <div className="px-2.5 py-1.5 border-b border-[var(--tv-border)] flex items-center justify-between gap-1">
          <span className="font-semibold text-[11px]">Pine Library</span>
          <div className="flex items-center gap-1">
            <button onClick={() => setPineImportModalOpen(true)} className="flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] text-[10px] cursor-pointer" title="Import .pine from local file or GitHub"><FileUp className="w-3 h-3 text-[#26a69a]" /> Import</button>
            <button onClick={() => void handleNew()} className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--tv-accent)] text-white text-[10px] cursor-pointer"><Plus className="w-3 h-3" /> New</button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-1 space-y-0.5">
          {pineScripts.map((sc) => {
            const mounted = mountedScripts.some((m) => m.id === sc.id || m.scriptId === sc.id);
            return (
              <div key={sc.id} onClick={() => { setActiveScriptId(sc.id); setName(sc.name); setCode(sc.code); setMobileSection("editor"); }} className={`group flex items-center justify-between gap-1 px-2 py-2 lg:py-1.5 rounded cursor-pointer ${selected?.id === sc.id ? "bg-[#2962ff24] text-[var(--tv-accent)] font-medium" : "hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text)]"}`}>
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {mounted && <span className="w-1.5 h-1.5 rounded-full bg-[#26a69a] shrink-0" title="Mounted on chart" />}
                  <span className="truncate">{sc.name}</span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button onClick={(e) => { e.stopPropagation(); void (mounted ? unmountScript(sc.id) : mountScript(sc.id)); }} title={mounted ? "Unmount from chart" : "Mount to chart"} className={`p-1 lg:p-0.5 rounded cursor-pointer ${mounted ? "text-[#26a69a]" : "opacity-100 lg:opacity-0 lg:group-hover:opacity-100 text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"}`}><Layers className="w-3 h-3" /></button>
                  <button onClick={(e) => { e.stopPropagation(); void deleteScript(sc.id); }} aria-label={`Delete script ${sc.name}`} className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 p-1 lg:p-0.5 hover:text-[#ef5350] cursor-pointer" title="Delete script"><Trash2 className="w-3.5 h-3.5 lg:w-3 lg:h-3" /></button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={`${mobileSection === "editor" ? "flex" : "hidden"} lg:flex flex-1 min-w-0 min-h-0 flex-col border border-[var(--tv-border)] rounded bg-[var(--tv-panel)] overflow-hidden`}>
        <div className="px-2.5 py-1.5 border-b border-[var(--tv-border)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Script name" className="w-36 sm:w-44 px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs text-[var(--tv-text)] outline-none focus:border-[var(--tv-accent)]" />
            <span className="hidden xl:inline text-[11px] text-[var(--tv-text-muted)]">LuxAlgo/PineTS (v5/v6) · {pane.symbol} ({pane.bars.length} bars)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button onClick={() => setPineImportModalOpen(true)} className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer" title="Import local .pine or GitHub URL"><FileUp className="w-3.5 h-3.5 text-[#26a69a]" /><span>Import .pine</span></button>
            {selected && <button onClick={() => setEditingInputsScriptId(selected.id)} className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer" title="Configure script input parameters"><Settings className="w-3.5 h-3.5" /><span>Inputs</span></button>}
            <button onClick={() => { navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => setErrorMsg("Clipboard copy failed; please select all and copy manually")); }} className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer" title="Copy source to clipboard">
              {copied ? <Check className="w-3.5 h-3.5 text-[#26a69a]" /> : <Copy className="w-3.5 h-3.5" />}<span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
            </button>
            <button onClick={() => void handleSave()} className="flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer"><Save className="w-3.5 h-3.5" /><span>Save</span></button>
            <button onClick={() => void handleRunAndMount()} disabled={running} className="flex items-center gap-1 px-3 py-1 rounded bg-[var(--tv-accent)] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"><Play className="w-3.5 h-3.5" /><span>{running ? "Running..." : selectedMounted ? "Update Overlay" : "Run & Add to Chart"}</span></button>
          </div>
        </div>
        <textarea value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} className="flex-1 w-full p-2.5 bg-[var(--tv-bg)] text-[var(--tv-text)] font-mono text-xs leading-relaxed outline-none resize-none" />
      </div>

      <div className={`${mobileSection === "console" ? "flex flex-1" : "hidden"} lg:flex lg:flex-none lg:w-64 shrink-0 border border-[var(--tv-border)] rounded bg-[var(--tv-panel)] p-2.5 flex-col gap-2 overflow-y-auto`}>
        <div className="flex items-center justify-between"><span className="font-semibold text-[11px]">Chart Stack ({mountedScripts.length})</span><span className="text-[10px] text-[var(--tv-text-muted)]">Multi-script overlays</span></div>
        {mountedScripts.length > 0 && (
          <div className="space-y-1">
            {mountedScripts.map((ms) => (
              <div key={ms.id} className="flex items-center justify-between gap-1 px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)]/70 text-[11px]">
                <span className="truncate flex-1">{ms.shortTitle || ms.name}</span>
                <div className="flex items-center gap-0.5 shrink-0">
                  {ms.inputMetas.length > 0 && <button onClick={() => setEditingInputsScriptId(ms.id)} className="p-0.5 text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Inputs"><Settings className="w-3 h-3" /></button>}
                  <button onClick={() => toggleMountedScriptVisible(ms.id)} className="p-0.5 text-[var(--tv-text-muted)] hover:text-[var(--tv-text)] cursor-pointer" title="Show/Hide">{ms.visible ? <Eye className="w-3 h-3 text-[#26a69a]" /> : <EyeOff className="w-3 h-3" />}</button>
                  <button onClick={() => void unmountScript(ms.id)} className="p-0.5 text-[var(--tv-text-muted)] hover:text-[#ef5350] cursor-pointer" title="Remove"><X className="w-3 h-3" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
        {(errorMsg || activeResult?.error) && <div className="p-2 rounded bg-[#ef5350]/15 text-[#ef5350] text-[11px] whitespace-pre-wrap break-all">{errorMsg || activeResult?.error}</div>}
        {statusMsg && <div className="p-2 rounded bg-[#26a69a]/15 text-[#26a69a] text-[11px]">{statusMsg}</div>}
        <div className="font-semibold text-[11px] pt-1 border-t border-[var(--tv-border)]/60">Output Series & Data Window</div>
        {!consolePlots.length ? (
          <div className="text-[11px] text-[var(--tv-text-muted)]">Supports Pine v5/v6: `input.*`, `request.security`, `plot`, `fill`, `bgcolor`, `barcolor`, `plotshape`, `line`/`label`/`box`/`table`. Drag & drop `.pine` files to import.</div>
        ) : (
          <div className="space-y-1">
            {consolePlots.map((p) => {
              let lv: number | null = null;
              for (let i = p.data.length - 1; i >= 0; i--) if (p.data[i].value !== null) { lv = p.data[i].value; break; }
              return (
                <div key={`${p.title}-${p.display ?? "all"}`} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)]/60 text-[11px]">
                  <span className="truncate">{p.title}</span><span className="font-mono text-[var(--tv-accent)] shrink-0">{lv !== null ? lv.toFixed(2) : "--"}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
