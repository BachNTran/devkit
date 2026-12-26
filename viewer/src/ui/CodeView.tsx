// Code in the module (WI-0014) and the hub's editor (WI-0015): a read-only, highlighted view of one artifact
// (served by GET /api/file, confined to the module's artifacts), opened from a module's artifact list or a
// block's `source:`; and "Open in editor" links into openvscode-server when the hub has one (SPEC §5.2, §5.3).
// Self-contained: its own tiny store, so the shared viewer store is untouched.
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { Code2, ExternalLink, X } from 'lucide-react';
import { editorInfo, editorLink, fetchArtifact, highlight, splitRef, unlockEditor, type ArtifactText, type EditorInfo } from '../lib/code';
import { useStore, useLive } from '../store';

const useCode = create<{ open: { module: string; ref: string } | null }>(() => ({ open: null }));
export const openCode = (module: string, ref: string) => useCode.setState({ open: { module, ref } });

// one editor state for every "Open in editor" on the page, so unlocking one unlocks them all
const useEditorState = create<{ e: EditorInfo | null }>(() => ({ e: null }));
function useEditor(): EditorInfo | null {
  const e = useEditorState((s) => s.e);
  useEffect(() => { if (!e) editorInfo().then((x) => useEditorState.setState({ e: x })); }, [e]);
  return e;
}

/** A file path that opens the code view (`ref` is relative to the module dir, optionally `:line`). */
export function CodeLink({ module, path: ref, className = '' }: { module: string; path: string; className?: string }) {
  return (
    <button type="button" data-testid="code-link" title={`Show ${ref}`} onClick={(e) => { e.stopPropagation(); openCode(module, ref); }}
      className={`min-w-0 truncate text-left font-mono text-xs text-fg/85 underline decoration-white/15 underline-offset-2 hover:text-fg hover:decoration-white/50 ${className}`}>
      {ref}
    </button>
  );
}

/** "Open in editor" for a path relative to the workspace root (a module dir or a file); hidden when no editor runs. */
export function OpenInEditor({ rel, label = 'Editor' }: { rel?: string; label?: string }) {
  const e = useEditor();
  const href = e ? editorLink(e, rel) : null;
  if (e?.configured && !href) {
    // WI-0077: no link without the passcode; asked once, then the link is kept for this tab
    const open = () => useStore.getState().asApprover(async () => {
      const x = await unlockEditor();
      useEditorState.setState({ e: x });
      const to = editorLink(x, rel);
      if (to) window.open(to, 'devkit-editor', 'noopener');
    }, 'The editor needs the passcode');
    return (
      <button type="button" onClick={open} data-testid="open-in-editor" data-locked="1" title="Open in the hub's editor (asks for the passcode)"
        className="inline-flex items-center gap-1 text-2xs text-dim hover:text-fg"><ExternalLink size={11} />{label}</button>
    );
  }
  if (!href) return null;
  return (
    <a href={href} target="devkit-editor" rel="noopener" data-testid="open-in-editor" title="Open in the hub's editor"
      className="inline-flex items-center gap-1 text-2xs text-dim hover:text-fg"><ExternalLink size={11} />{label}</a>
  );
}

const join = (...p: string[]) => p.filter(Boolean).join('/');

/** The code view itself; mount once (App). */
export function CodeHost() {
  const live = useLive();
  const open = useCode((s) => s.open);
  const model = useStore((s) => s.model);
  const [file, setFile] = useState<ArtifactText | null>(null);
  const [err, setErr] = useState('');
  const close = () => useCode.setState({ open: null });
  const ref = open ? splitRef(open.ref) : null;
  const modPath = open && model ? model.modules[open.module]?.path ?? '' : '';

  useEffect(() => {
    setFile(null); setErr('');
    if (!open || !live) return;
    let on = true;
    fetchArtifact(open.module, splitRef(open.ref).path).then((f) => on && setFile(f), (e) => on && setErr((e as Error).message));
    return () => { on = false; };
  }, [open?.module, open?.ref]);

  useEffect(() => {
    if (!file || !ref?.line) return;
    document.querySelector(`[data-testid="code-view"] [data-line="${ref.line}"]`)?.scrollIntoView({ block: 'center' });
  }, [file, ref?.line]);

  useEffect(() => {
    if (!open) return;
    // capture, and mark it handled: one Esc closes the code view only, not the page under it too
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [open]);

  if (!open || !ref) return null;
  const lines = file?.text !== undefined ? highlight(file.text, file.language).split('\n') : [];
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop(); // the file's final newline
  return (
    <div className="fixed inset-0 z-[76] grid place-items-center bg-black/55 p-3" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" data-testid="code-view" className="flex h-[min(86vh,900px)] w-[min(1000px,100%)] flex-col overflow-hidden rounded-2xl border border-line2 bg-s1 shadow-pop">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <Code2 size={14} className="shrink-0 text-dim" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-xs text-fg" title={join(modPath, ref.path)}>{ref.path}</div>
            <div className="truncate text-2xs text-dim">{open.module}{file ? ` · ${file.role} · ${file.language} · ${file.size} B` : ''}{file?.truncated ? ' · first 1 MB' : ''}</div>
          </div>
          <OpenInEditor rel={join(modPath, ref.path)} label="Open in editor" />
          <button aria-label="Close" onClick={close} className="grid h-7 w-7 place-items-center rounded-md text-mute hover:bg-white/[0.06]"><X size={14} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-black/20">
          {!live ? <div className="p-4 text-sm text-dim">Code is shown in the live hub only: this page has no engine to read files from.</div>
            : err ? <div className="p-4 text-sm text-[#f87171]" data-testid="code-error">{err}</div>
            : !file ? <div className="p-4 text-sm text-dim">Loading…</div>
            : file.binary ? <div className="p-4 text-sm text-dim">Binary file, not shown.</div>
            : (
              <pre className="py-2 [&_.tk-com]:text-[#7d8590] [&_.tk-com]:italic [&_.tk-str]:text-[#a5d6a7] [&_.tk-num]:text-[#f0b37e] [&_.tk-kw]:text-[#82aaff] font-mono text-[12px] leading-[18px]" data-testid="code-text">
                {lines.map((l, i) => (
                  <div key={i} data-line={i + 1} className={`flex ${ref.line === i + 1 ? 'bg-[#fbbf24]/10' : ''}`}>
                    <span className="w-12 shrink-0 select-none pr-3 text-right text-dim/70">{i + 1}</span>
                    <code className="whitespace-pre pr-4 text-fg/90" dangerouslySetInnerHTML={{ __html: l || ' ' }} />
                  </div>
                ))}
              </pre>
            )}
        </div>
      </div>
    </div>
  );
}
