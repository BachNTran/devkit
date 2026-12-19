// Progress hub (WI-0012, WRK-11): work in progress at a glance, per topic (WRK-10) — who is on what,
// the last report and its files, open questions with their context, blocked items and on what.
import { useEffect, useRef } from 'react';
import { Activity, Ban, Bot, CircleHelp, Eye, FileText, X } from 'lucide-react';
import { useStore } from '../store';
import type { ThreadEntry, WorkItem } from '../types';
import { relTime } from '../lib/hooks';
import { statusColor, statusLabel } from '../lib/theme';
import { IconButton, OriginBadge } from './bits';
import { itemOrigin } from '../lib/origin';
import { goItem } from '../lib/actions';

export const lastReport = (w: WorkItem): ThreadEntry | undefined =>
  [...(w.thread ?? [])].reverse().find((t) => t.kind === 'report') ?? (w.thread ?? []).slice(-1)[0];

const ACTIVE = new Set(['in_progress', 'blocked', 'review']);

export function ProgressButton() {
  const ix = useStore((s) => s.ix)!;
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  const items = ix.model.work.items;
  const active = items.filter((i) => ACTIVE.has(i.status)).length;
  const questions = items.reduce((n, i) => n + (i.thread ?? []).filter((t) => t.kind === 'question' && t.open).length, 0);
  return (
    <button onClick={() => set({ panel: panel === 'progress' ? null : 'progress', menu: null })} data-testid="progress"
      className={`flex h-10 items-center gap-1.5 rounded-lg px-2 text-xs transition-colors md:h-8 ${panel === 'progress' ? 'bg-white/[0.08] text-fg' : 'text-mute hover:bg-white/[0.06]'}`}>
      <Activity size={13} className={active ? 'text-[#5eead4]' : 'text-dim'} /> <span className="max-xl:hidden">Progress</span>
      <span className={active ? 'text-[#5eead4]' : 'text-dim'}>{active}</span>
      {questions > 0 && <span className="inline-flex items-center gap-0.5 text-[#f2b450]" title={`${questions} open question${questions === 1 ? '' : 's'}`}><CircleHelp size={12} />{questions}</span>}
    </button>
  );
}

function Row({ w, children }: { w: WorkItem; children?: React.ReactNode }) {
  const ix = useStore((s) => s.ix);
  return (
    <button onClick={() => goItem(w.id)} data-item={w.id} data-status={w.status}
      className="fx-row block w-full px-2.5 py-2 text-left">
      <span className="flex items-center gap-2">
        <span className="font-mono text-2xs text-mute">{w.id}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-fg/90">{w.title}</span>
        <OriginBadge o={ix ? itemOrigin(ix, w) : undefined} />
        <span className="fx-status-chip shrink-0" style={{ ['--sc' as string]: statusColor(w.status) }}>{statusLabel(w.status)}</span>
      </span>
      {w.owner && <span className="mt-0.5 flex items-center gap-1 text-2xs text-dim"><Bot size={11} />{w.owner}</span>}
      {children}
    </button>
  );
}

function Report({ e }: { e?: ThreadEntry }) {
  if (!e) return <span className="mt-1 block text-2xs text-dim">no report yet</span>;
  return (
    <span className="mt-1 block text-xs text-mute" data-testid="progress-report">
      <span className="text-dim">{e.kind === 'report' ? 'last report' : `last ${e.kind}`} · {relTime(e.at)} · </span>
      <span className="line-clamp-2">{e.text}</span>
      {!!e.files?.length && (
        <span className="mt-1 flex flex-wrap gap-1" data-testid="progress-files">
          {e.files.map((f) => <span key={f} className="inline-flex items-center gap-1 rounded border border-line px-1 font-mono text-[10.5px] text-fg/75"><FileText size={10} />{f}</span>)}
        </span>
      )}
    </span>
  );
}

export function ProgressPanel() {
  const ix = useStore((s) => s.ix)!;
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panel !== 'progress') return;
    const h = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current && !ref.current.contains(t) && !t.closest('[data-testid="progress"]')) set({ panel: null });
    };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [panel, set]);
  if (panel !== 'progress') return null;

  const items = ix.model.work.items.filter((i) => i.status !== 'done');
  const topics = [...new Set(items.map((i) => i.topic ?? ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  return (
    <div ref={ref} className="fixed bottom-3 right-3 top-14 z-[60] flex w-[min(480px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border border-line bg-s2 shadow-pop" data-testid="progress-panel" role="dialog" aria-label="Progress">
      <div className="flex items-center border-b border-line px-3 py-2.5">
        <span className="text-sm font-medium">Progress</span>
        <span className="ml-2 text-xs text-dim">by topic · open items</span>
        <IconButton label="Close" className="ml-auto -mr-1" onClick={() => set({ panel: null })}><X size={14} /></IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-1.5">
        {topics.length === 0 && <div className="px-3 py-6 text-center text-sm text-mute">Nothing open.</div>}
        {topics.map((t) => {
          const its = items.filter((i) => (i.topic ?? '') === t);
          const doing = its.filter((i) => i.status === 'in_progress');
          const blocked = its.filter((i) => i.status === 'blocked');
          const review = its.filter((i) => i.status === 'review');
          const asked = its.filter((i) => i.status === 'planned' && i.place);
          const planned = its.filter((i) => i.status === 'planned' && !i.place);
          const qs = its.flatMap((i) => (i.thread ?? []).map((e, k) => ({ i, e, before: (i.thread ?? [])[k - 1] })).filter((x) => x.e.kind === 'question' && x.e.open));
          return (
            <section key={t || '-'} className="mb-1.5 rounded-lg border border-line" data-testid="progress-topic" data-topic={t}>
              <div className="flex items-center gap-2 border-b border-line px-2.5 py-1.5">
                <span className="text-2xs font-semibold uppercase tracking-[0.08em] text-fg/80">{t || 'no topic'}</span>
                <span className="ml-auto text-2xs text-dim">{doing.length} in progress{blocked.length ? ` · ${blocked.length} blocked` : ''}{qs.length ? ` · ${qs.length} question${qs.length === 1 ? '' : 's'}` : ''}</span>
              </div>
              {qs.map(({ i, e, before }) => (
                <button key={`${i.id}-${e.at}`} onClick={() => goItem(i.id)} data-testid="progress-question" className="block w-full px-2.5 py-2 text-left hover:bg-white/[0.04]">
                  <span className="flex items-center gap-1.5 text-2xs text-[#f2b450]"><CircleHelp size={12} />question · {e.from} · {relTime(e.at)} · {i.id}</span>
                  <span className="mt-0.5 block text-sm text-fg/90">{e.text}</span>
                  <span className="mt-0.5 block truncate text-2xs text-dim">re: {i.title}{before ? ` — after: “${before.text}”` : ''}</span>
                </button>
              ))}
              {doing.map((w) => <Row key={w.id} w={w}><Report e={lastReport(w)} /></Row>)}
              {blocked.map((w) => (
                <Row key={w.id} w={w}>
                  <span className="mt-1 flex items-start gap-1 text-xs text-[#e0736b]" data-testid="progress-blocked"><Ban size={12} className="mt-0.5 shrink-0" />on: {(w.thread ?? []).slice(-1)[0]?.text ?? 'no note saying on what (WRK-9)'}</span>
                </Row>
              ))}
              {review.map((w) => <Row key={w.id} w={w}><span className="mt-1 flex items-center gap-1 text-xs text-[#f2b450]"><Eye size={12} />waiting for your review</span></Row>)}
              {asked.map((w) => (
                <Row key={w.id} w={w}>
                  <span className="mt-1 block text-xs text-mute" data-testid="progress-asked">asked on <span className="font-mono text-fg/80">{w.place!.module}{w.place!.block ? ` · ${w.place!.block}` : ''}</span> · “{(w.thread ?? []).find((e) => e.kind === 'ask')?.text ?? w.title}” · not started</span>
                </Row>
              ))}
              {planned.length > 0 && <div className="px-2.5 py-1.5 text-2xs text-dim">{planned.length} planned: {planned.map((w) => w.id).join(', ')}</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
