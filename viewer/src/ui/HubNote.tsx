// The hub's feedback button (WI-0029, SPEC §4.2): point at anything on the page — one element or a
// group of blocks, modules, facets, items, docs — write a note, paste images. It goes to the director's
// inbox, who files work items where they belong (WAY-14). Not module feedback: that is the block menu.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, ImagePlus, MessageSquareShare, X } from 'lucide-react';
import { useStore, useLive } from '../store';
import { postInbox, type InboxTarget } from '../lib/source';
import { safeStorage } from '../lib/hooks';
import { Button } from './bits';

const UI = '[data-picker-ui]';
const MAX_IMAGES = 4; // SPEC §4.2: the server refuses more
const MAX_BYTES = 5_000_000;
const STORE_KEY = 'devkit.inbox.v1';

interface Pick { el: Element; target: InboxTarget; key: string }

/** CSS path of an element, short enough to read: stops at an id or a test id. */
function cssPath(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== document.body && parts.length < 6) {
    const tid = cur.getAttribute('data-testid');
    if (cur.id) { parts.unshift(`#${cur.id}`); break; }
    if (tid) { parts.unshift(`[data-testid="${tid}"]`); break; }
    const tag: string = cur.tagName.toLowerCase();
    const sib = cur.parentElement ? [...cur.parentElement.children].filter((c) => c.tagName === cur!.tagName) : [];
    parts.unshift(sib.length > 1 ? `${tag}:nth-of-type(${sib.indexOf(cur) + 1})` : tag);
    cur = cur.parentElement;
  }
  return parts.join(' > ');
}

const text = (el: Element) => ((el as HTMLElement).innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80);

/** What a picked element stands for: a block, a tagged hub thing (data-pick), or just the element. */
function describe(el: Element): Pick {
  const s = useStore.getState();
  const rfNode = el.closest('.react-flow__node[data-id]');
  if (rfNode) {
    const id = rfNode.getAttribute('data-id')!;
    const f = s.ix?.model.modules[s.module]?.facets.find((x) => x.id === s.facet);
    const label = f?.nodes.find((n) => n.id === id)?.label ?? text(rfNode);
    return { el: rfNode, key: `block:${s.module}#${s.facet}#${id}`, target: { kind: 'block', module: s.module, facet: s.facet, block: id, label } };
  }
  const tagged = el.closest('[data-pick]');
  if (tagged) {
    const v = tagged.getAttribute('data-pick')!;
    const label = tagged.getAttribute('data-pick-label') ?? text(tagged);
    const i = v.indexOf(':');
    const kind = v.slice(0, i) as InboxTarget['kind'];
    const ref = v.slice(i + 1);
    const t: InboxTarget = { kind, label };
    if (kind === 'module') t.module = ref;
    else if (kind === 'facet') [t.module, t.facet] = ref.split('#');
    else if (kind === 'item') t.item = ref;
    else if (kind === 'doc') t.path = ref;
    return { el: tagged, key: v, target: t };
  }
  const sel = cssPath(el);
  return { el, key: `element:${sel}`, target: { kind: 'element', selector: sel, label: text(el) || el.tagName.toLowerCase() } };
}

export function HubNoteButton() {
  const set = useStore((s) => s.set);
  const mode = useStore((s) => s.hubNote);
  return (
    <button onClick={() => set({ hubNote: mode ? null : 'pick', menu: null })} data-testid="hub-feedback" data-picker-ui
      title="Send a contextual note to the director"
      className={`flex h-10 items-center gap-1.5 rounded-lg px-2 text-xs transition-colors md:h-8 ${mode ? 'bg-[#5eead4]/15 text-[#5eead4]' : 'text-mute hover:bg-white/[0.06]'}`}>
      <MessageSquareShare size={13} /> <span className="max-xl:hidden">Note</span>
    </button>
  );
}

export function HubNote() {
  const live = useLive();
  const mode = useStore((s) => s.hubNote);
  const set = useStore((s) => s.set);
  const say = useStore((s) => s.say);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [hover, setHover] = useState<Element | null>(null);
  const [, tick] = useState(0);
  const [note, setNote] = useState('');
  const [images, setImages] = useState<{ type: string; data: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => { setPicks([]); setHover(null); setNote(''); setImages([]); setBusy(false); }, []);
  const close = useCallback(() => { set({ hubNote: null }); reset(); }, [set, reset]);

  // pick mode: every click on the page picks (or drops) what is under it, instead of acting
  useEffect(() => {
    if (mode !== 'pick') return;
    const inUi = (e: Event) => !!(e.target as Element | null)?.closest?.(UI);
    const swallow = (e: Event) => { if (!inUi(e)) { e.preventDefault(); e.stopPropagation(); } };
    const move = (e: PointerEvent) => setHover(inUi(e) ? null : document.elementFromPoint(e.clientX, e.clientY));
    const click = (e: MouseEvent) => {
      if (inUi(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el) return;
      const p = describe(el);
      setPicks((cur) => (cur.some((x) => x.key === p.key) ? cur.filter((x) => x.key !== p.key) : [...cur, p]));
    };
    const evs = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'contextmenu'] as const;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('click', click, true);
    for (const ev of evs) window.addEventListener(ev, swallow, true);
    let raf = 0;
    const loop = () => { tick((n) => n + 1); raf = requestAnimationFrame(loop); }; // keep outlines on their elements while the canvas pans
    raf = requestAnimationFrame(loop);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('click', click, true);
      for (const ev of evs) window.removeEventListener(ev, swallow, true);
      cancelAnimationFrame(raf);
    };
  }, [mode]);

  // keys win over the app's own shortcuts while the note is open
  useEffect(() => {
    if (!mode) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (mode === 'write') set({ hubNote: 'pick' }); else close(); }
      else if (mode === 'pick' && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); set({ hubNote: 'write' }); }
      else if (mode === 'pick') e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [mode, set, close]);

  const addFiles = useCallback((files: File[]) => {
    for (const f of files.filter((x) => x.type.startsWith('image/'))) {
      if (f.size > MAX_BYTES) { say(`${f.name || 'image'} is over 5 MB`, 'warn'); continue; }
      const r = new FileReader();
      r.onload = () => setImages((cur) => (cur.length >= MAX_IMAGES ? cur : [...cur, { type: f.type, data: String(r.result) }]));
      r.readAsDataURL(f);
    }
  }, [say]);

  const send = async () => {
    const t = note.trim();
    if (!t || busy) return;
    const body = { text: t, url: location.hash, targets: picks.map((p) => p.target), images };
    setBusy(true);
    if (!live) {
      try {
        const st = safeStorage();
        const all = JSON.parse(st?.getItem(STORE_KEY) ?? '[]') as unknown[];
        st?.setItem(STORE_KEY, JSON.stringify([...all, { ...body, at: new Date().toISOString() }]));
      } catch { /* full or blocked: the toast still says it was not sent */ }
      say('Static build: note kept in this browser only — not sent to the director', 'warn');
      return close();
    }
    try {
      const e = await postInbox(body);
      say(`Sent to the director's inbox · ${e.id}`);
      close();
    } catch (err) {
      say(String((err as Error).message ?? err), 'err');
      setBusy(false);
    }
  };

  if (!mode) return null;
  const rect = (el: Element) => el.getBoundingClientRect();
  const hov = hover && !hover.closest(UI) ? describe(hover) : null;

  return (
    <>
      {mode === 'pick' && (
        <>
          {picks.map((p) => {
            const r = rect(p.el);
            return <div key={p.key} className="pointer-events-none fixed z-[85] rounded-md border-2 border-[#5eead4] bg-[#5eead4]/10" style={{ left: r.left - 3, top: r.top - 3, width: r.width + 6, height: r.height + 6 }} data-testid="hub-pick-mark" />;
          })}
          {hov && (() => {
            const r = rect(hov.el);
            return <div className="pointer-events-none fixed z-[84] rounded-md border border-dashed border-[#5eead4]/80" style={{ left: r.left - 2, top: r.top - 2, width: r.width + 4, height: r.height + 4 }} />;
          })()}
          <div data-picker-ui data-testid="hub-pick-bar" role="status"
            className="fixed bottom-4 left-1/2 z-[86] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full border border-[#5eead4]/40 bg-s2 py-1.5 pl-3.5 pr-1.5 text-sm shadow-pop">
            <Crosshair size={14} className="shrink-0 text-[#5eead4]" />
            <span className="min-w-0 truncate text-fg/90">
              {picks.length ? <><b className="font-semibold">{picks.length} picked</b> — click more, or click again to drop</> : 'Point at what this is about — click one or several things'}
            </span>
            <Button primary onClick={() => set({ hubNote: 'write' })} data-testid="hub-pick-done">Write note</Button>
            <button aria-label="Cancel" onClick={close} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-mute hover:bg-white/[0.06]"><X size={15} /></button>
          </div>
        </>
      )}
      {mode === 'write' && (
        <div data-picker-ui className="fixed inset-0 z-[86] grid place-items-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) set({ hubNote: 'pick' }); }}>
          <div role="dialog" aria-modal="true" aria-label="Note to the director" data-testid="hub-note"
            className="w-[min(520px,100%)] rounded-2xl border border-line2 bg-s2 shadow-pop"
            onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); addFiles(fs); } }}>
            <div className="flex items-start gap-2 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-fg">Note to the director</div>
                <div className="mt-0.5 text-2xs text-dim">They file it as work where it belongs. For a block's own feedback, right-click the block.</div>
              </div>
              <button aria-label="Close" onClick={close} className="grid h-7 w-7 place-items-center rounded-md text-mute hover:bg-white/[0.06]"><X size={14} /></button>
            </div>
            <div className="p-4">
              <div className="mb-2 flex flex-wrap items-center gap-1.5" data-testid="hub-note-targets">
                {picks.length === 0 && <span className="text-xs text-dim">Nothing picked — the note is about this view ({location.hash || 'home'}).</span>}
                {picks.map((p) => (
                  <span key={p.key} className="inline-flex h-7 max-w-full items-center gap-1 rounded-md border border-line2 pl-2 pr-0.5 text-xs text-fg/90" data-kind={p.target.kind}>
                    <span className="text-dim">{p.target.kind}</span>
                    <span className="min-w-0 truncate">{p.target.label || p.target.block || p.target.module || p.target.selector}</span>
                    <button aria-label="Remove" onClick={() => setPicks((cur) => cur.filter((x) => x.key !== p.key))} className="grid h-6 w-6 place-items-center rounded text-dim hover:text-fg"><X size={12} /></button>
                  </span>
                ))}
                <button onClick={() => set({ hubNote: 'pick' })} className="h-7 rounded-md px-2 text-xs text-[#5eead4] hover:bg-white/[0.05]">+ pick more</button>
              </div>
              <textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} rows={5} data-testid="hub-note-text"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); }}
                placeholder="What is wrong, missing or confusing? Paste screenshots here."
                className="w-full resize-y rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-sm text-fg outline-none placeholder:text-dim focus:border-line2" />
              {images.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {images.map((im, i) => (
                    <span key={i} className="relative" data-testid="hub-note-image">
                      <img src={im.data} alt={`pasted image ${i + 1}`} className="h-16 w-24 rounded-md border border-line object-cover" />
                      <button aria-label="Remove image" onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}
                        className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-line2 bg-s3 text-mute hover:text-fg"><X size={11} /></button>
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-3 flex items-center gap-2">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
                <Button onClick={() => fileRef.current?.click()} disabled={images.length >= MAX_IMAGES}><ImagePlus size={14} /> Image</Button>
                <span className="min-w-0 flex-1 truncate text-2xs text-dim">{live ? 'Goes to work/inbox for the director.' : 'Static build: kept in this browser, not sent.'}</span>
                <Button primary disabled={!note.trim() || busy} onClick={send} data-testid="hub-note-send">{busy ? 'Sending…' : 'Send'}</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
