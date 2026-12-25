import { FileCode2, Link2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { api } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import { ModalShell } from "./ui/Primitives";

export function PineImportModal() {
  const { pineImportModalOpen, setPineImportModalOpen, createScript, mountScript, setActiveScriptId, importPineFromFile } = useAppStore(
    useShallow((s) => ({
      pineImportModalOpen: s.pineImportModalOpen, setPineImportModalOpen: s.setPineImportModalOpen,
      createScript: s.createScript, mountScript: s.mountScript,
      setActiveScriptId: s.setActiveScriptId, importPineFromFile: s.importPineFromFile,
    }))
  );

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string; source_url: string; raw_url: string; code: string; line_count: number } | null>(null);

  if (!pineImportModalOpen) return null;
  const close = () => { setPineImportModalOpen(false); setErrorClean(); };
  const setErrorClean = () => setErrMsg(null);

  const handleFetchUrl = async () => {
    const u = urlInput.trim();
    if (!u) return;
    setLoading(true); setErrorClean(); setPreview(null);
    try { setPreview(await api.importScriptFromUrl(u)); }
    catch (e) { setErrMsg(e instanceof Error ? e.message : "Failed to fetch script from URL"); }
    finally { setLoading(false); }
  };

  const handleConfirmUrl = async () => {
    if (!preview) return;
    setLoading(true); setErrorClean();
    try {
      const c = await createScript(preview.name, "pine", preview.code, { source_url: preview.source_url, mounted: true });
      setActiveScriptId(c.id);
      await mountScript(c.id, { code: c.code, name: c.name, persist: false });
      setPreview(null); setUrlInput(""); close();
    } catch (e) { setErrMsg(e instanceof Error ? e.message : "Failed to compile or mount script"); }
    finally { setLoading(false); }
  };

  const handleFile = async (f?: File) => {
    if (!f) return;
    setLoading(true); setErrorClean();
    try { setActiveScriptId((await importPineFromFile(f)).id); close(); }
    catch (e) { setErrMsg(e instanceof Error ? e.message : "Failed to import local script"); }
    finally { setLoading(false); }
  };

  return (
    <ModalShell onClose={close} title={<><FileCode2 className="w-4 h-4 text-[var(--tv-accent)]" /><span>Import .pine Script (Local File / GitHub URL)</span></>}>
      <div className="p-4 space-y-4 text-xs">
        {errMsg && <div className="p-2.5 rounded bg-[#ef5350]/15 text-[#ef5350] text-[11px] whitespace-pre-wrap break-all">{errMsg}</div>}
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 font-semibold text-[11px] text-[var(--tv-text-muted)]"><Link2 className="w-3.5 h-3.5" /><span>Option 1: Paste a GitHub file URL or Raw URL</span></label>
          <div className="flex gap-2">
            <input value={urlInput} onChange={(e) => setUrlInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void handleFetchUrl(); }} placeholder="https://github.com/owner/repo/blob/main/src/script.pine" className="flex-1 px-2.5 py-2 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-base sm:text-xs text-[var(--tv-text)] outline-none focus:border-[var(--tv-accent)]" />
            <button type="button" disabled={loading || !urlInput.trim()} onClick={() => void handleFetchUrl()} className="px-3 py-2 rounded bg-[var(--tv-accent)] text-white font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0">{loading && !preview ? "Fetching..." : "Fetch Preview"}</button>
          </div>
          <div className="text-[11px] text-[var(--tv-text-muted)]">Automatically converts GitHub `/blob/` URLs to `raw.githubusercontent.com` direct links to bypass browser CORS.</div>
        </div>

        {preview && (
          <div className="p-3 rounded border border-[var(--tv-accent)]/50 bg-[var(--tv-bg)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--tv-text)] truncate">{preview.name}</span>
              <span className="px-1.5 py-0.5 rounded bg-[#26a69a]/20 text-[#26a69a] text-[10px] shrink-0">{preview.line_count} Pine lines</span>
            </div>
            <div className="text-[10px] text-[var(--tv-text-muted)] break-all">Raw: {preview.raw_url}</div>
            <pre className="p-2 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] text-[10px] font-mono max-h-32 overflow-y-auto text-[var(--tv-text-muted)]">{preview.code.split("\n").slice(0, 14).join("\n")}</pre>
            <button type="button" disabled={loading} onClick={() => void handleConfirmUrl()} className="w-full py-2 rounded bg-[#26a69a] text-white font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer">{loading ? "Parsing and mounting to chart..." : "Import & Mount to Chart"}</button>
          </div>
        )}

        <div className="space-y-2 pt-2 border-t border-[var(--tv-border)]">
          <div className="flex items-center gap-1.5 font-semibold text-[11px] text-[var(--tv-text-muted)]"><Upload className="w-3.5 h-3.5" /><span>Option 2: Choose or drag & drop a local .pine / .txt file</span></div>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); void handleFile(e.dataTransfer.files?.[0]); }}
            onClick={() => fileRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition ${dragOver ? "border-[var(--tv-accent)] bg-[#2962ff18]" : "border-[var(--tv-border)] hover:border-[var(--tv-accent)] bg-[var(--tv-bg)]/50"}`}
          >
            <Upload className="w-6 h-6 mx-auto mb-2 text-[var(--tv-accent)]" />
            <div className="text-[var(--tv-text)] font-medium">Click to browse, or drop a `.pine` file here</div>
            <div className="text-[11px] text-[var(--tv-text-muted)] mt-1">Supports `.pine` / `.txt` / `.pinescript` (UTF-8)</div>
            <input ref={fileRef} type="file" accept=".pine,.txt,.pinescript" className="hidden" onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
