// Change digest since last visit (WI-0013): on opening the hub, everything that changed since the owner last
// marked the digest seen, plus what waits for them now. Each line jumps to the thing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Box, CircleHelp, Eye, FileText, GitCommitHorizontal, MessageSquare, NotebookText, Shapes, X } from 'lucide-react';
import { useStore, reviewQueue } from '../store';
import { digest, loadSnapshot, saveSnapshot, type AwayKind, type AwayLine, type Snapshot } from '../lib/away';
import { relTime } from '../lib/hooks';
import { Button, IconButton } from './bits';
import { goItem } from '../lib/actions';

const ICON: Record<AwayKind, typeof Bell> = {
  module: Box, doc: NotebookText, blocks: Shapes, item: GitCommitHorizontal, question: CircleHelp, report: FileText, feedback: MessageSquare,
};

/** The stored fingerprint, read once per model; a first visit stores one silently. */
function usePrev(): [Snapshot | null, () => void] {
  const model = useStore((s) => s.model);
  const [prev, setPrev] = useState<Snapshot | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!model) return;
    const p = loadSnapshot(model);
    if (!p) saveSnapshot(model);
    setPrev(p);
    if (first.current && p && digest(p, model).length) useStore.getState().set({ panel: 'away' }); // greet with the digest
    first.current = false;
  }, [model]);
  const seen = () => {
    if (!model) return;
    saveSnapshot(model);
    setPrev(loadSnapshot(model));
  };
  return [prev, seen];
}

export function Away() {
  const model = useStore((s) => s.model)!;
  const ix = useStore((s) => s.ix)!;
  const panel = useStore((s) => s.panel);
  const approvals = useStore((s) => s.approvals);
  const set = useStore((s) => s.set);
  const navigate = useStore((s) => s.navigate);
  const [prev, seen] = usePrev();
  const lines = useMemo(() => (prev ? digest(prev, model) : []), [prev, model]);
  const waiting = useMemo(() => Object.values(model.modules).flatMap((m) => m.facets.map((f) => ({ m, f, n: reviewQueue(approvals, m.id, f).length })).filter((x) => x.n > 0)), [model, approvals]);

  const go = (l: AwayLine) => {
    set({ panel: null });
    if ('item' in l.go) return goItem(l.go.item);
    const g = l.go;
    navigate({ module: g.module, facet: g.facet ?? '' }, { select: g.select ?? null });
    if (g.select) setTimeout(() => useStore.getState().focusNode(g.select!), 420);
  };

  return (
    <>
      {lines.length > 0 && (
        <button onClick={() => set({ panel: panel === 'away' ? null : 'away' })} data-testid="away"
          className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-xs text-[#f2b450] transition-colors hover:bg-white/[0.06] md:h-8"
          title={`Changes since you marked them seen ${prev ? relTime(prev.at) : ''}`}>
          <Bell size={13} /> <span className="max-xl:hidden">Since last visit</span> <span>{lines.length}</span>
        </button>
      )}
      {panel === 'away' && createPortal(
        <div className="fixed bottom-3 right-3 top-14 z-[60] flex w-[min(500px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border border-line bg-s2 shadow-pop" data-testid="away-panel" role="dialog" aria-label="Change digest since last visit">
          <div className="flex items-center border-b border-line px-3 py-2.5">
            <span className="text-sm font-medium">Change digest since last visit</span>
            <span className="ml-2 truncate text-xs text-dim">{prev ? `since ${relTime(prev.at)}` : ''} · {lines.length} change{lines.length === 1 ? '' : 's'}</span>
            <IconButton label="Close" className="ml-auto -mr-1" onClick={() => set({ panel: null })}><X size={14} /></IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-1.5">
            {lines.length === 0 && <div className="px-3 py-6 text-center text-sm text-mute">Nothing changed since you last looked.</div>}
            {lines.map((l) => {
              const I = ICON[l.kind];
              return (
                <button key={l.key} onClick={() => go(l)} data-testid="away-line" data-kind={l.kind} className="flex w-full items-start gap-2.5 fx-row px-2.5 py-2 text-left ">
                  <I size={14} className={`mt-0.5 shrink-0 ${l.kind === 'question' ? 'text-[#f2b450]' : 'text-mute'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-fg/90 [overflow-wrap:anywhere]">{l.text}</span>
                    {l.sub && <span className="mt-0.5 block truncate text-2xs text-dim">{l.sub}</span>}
                    {!!l.files?.length && (
                      <span className="mt-1 flex flex-wrap gap-1" data-testid="away-files">
                        {l.files.map((f) => <span key={f} className="inline-flex items-center gap-1 rounded border border-line px-1 font-mono text-[10.5px] text-fg/75"><FileText size={10} />{f}</span>)}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
            {waiting.length > 0 && (
              <div className="mt-1.5 border-t border-line pt-1.5" data-testid="away-review">
                <div className="px-2.5 py-1 text-2xs font-medium uppercase tracking-[0.08em] text-dim">Pending review</div>
                {waiting.map(({ m, f, n }) => (
                  <button key={`${m.id}|${f.id}`} onClick={() => { set({ panel: null }); navigate({ module: m.id, facet: f.id }); }}
                    className="flex w-full items-center gap-2.5 fx-row px-2.5 py-1.5 text-left text-sm text-fg/85 ">
                    <Eye size={13} className="shrink-0 text-[#f2b450]" />
                    <span className="min-w-0 flex-1 truncate">{m.title} · {f.title}</span>
                    <span className="text-2xs text-[#f2b450]">{n} block{n === 1 ? '' : 's'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 border-t border-line px-3 py-2">
            <span className="min-w-0 flex-1 text-2xs text-dim">Remembered in this browser. {ix.model.work.items.length} items, {Object.keys(model.modules).length} modules checked.</span>
            <Button primary onClick={() => { seen(); set({ panel: null }); }} data-testid="away-seen">Mark all seen</Button>
          </div>
        </div>,
        document.body, // outside the top bar: its backdrop blur would trap a fixed panel
      )}
    </>
  );
}
