// Progress hub (WI-0012, WRK-11; WI-0058, WI-0059): work in progress at a glance, one small group per release in
// progress — who is on what, the last report and its files, open questions with their context, blocked items and on what.
import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, Ban, Bot, ChevronRight, CircleHelp, Eye, FileText, Package, X } from 'lucide-react';
import { useStore } from '../store';
import type { ThreadEntry, WorkItem } from '../types';
import { relTime, useIsPhone } from '../lib/hooks';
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

// WI-0058, WI-0059 (DIA-20, WRK-18): each release in progress is one small group — its items (at most 4) as blocks
// in their phase lane (planned → in progress → review → done; an item's status is its phase), who is on each and
// what they are doing now (live: the model and agents feeds over SSE), what blocks it; its open questions under it.
// Planned releases and items outside a release fold away below. Click a block to open the item.
const LANES: { id: string; label: string; has: (st: string) => boolean }[] = [
  { id: 'planned', label: 'Planned', has: (st) => st === 'planned' },
  { id: 'doing', label: 'In progress', has: (st) => st === 'in_progress' || st === 'blocked' },
  { id: 'review', label: 'Review', has: (st) => st === 'review' },
  { id: 'done', label: 'Done', has: (st) => st === 'done' },
];

function ItemBlock({ w }: { w: WorkItem }) {
  const ix = useStore((s) => s.ix);
  const agents = useStore((s) => s.agents);
  const e = lastReport(w);
  const qs = (w.thread ?? []).filter((t) => t.kind === 'question' && t.open).length;
  const live = agents?.agents.find((a) => a.item === w.id && a.state !== 'done');
  const c = statusColor(w.status);
  return (
    <button onClick={() => goItem(w.id)} data-item={w.id} data-status={w.status} data-topic={w.topic ?? ''}
      className="fx-click !items-start !gap-1 flex-col px-2.5 py-2" style={{ boxShadow: `inset 3px 0 0 ${c}` }} title={`${w.id} · ${w.title}`}>
      <span className="flex w-full min-w-0 items-center gap-1.5">
        <span className="shrink-0 whitespace-nowrap font-mono text-2xs text-mute">{w.id}</span>
        {w.status === 'blocked' && <span className="inline-flex min-w-0 items-center gap-0.5 text-2xs text-[#e0736b]" title="blocked"><Ban size={11} className="shrink-0" /><span className="truncate">blocked</span></span>}
        {qs > 0 && <span className="inline-flex items-center gap-0.5 text-2xs text-[#f2b450]" title={`${qs} open question${qs === 1 ? '' : 's'}`}><CircleHelp size={11} />{qs}</span>}
        <ChevronRight size={13} className="fx-chev" />
      </span>
      <span className="line-clamp-2 w-full text-[12.5px] leading-[17px] text-fg/90">{w.title}</span>
      <span className="flex w-full min-w-0 items-center gap-1 text-2xs text-dim">
        {w.owner ? <><Bot size={11} className={`shrink-0 ${live?.online ? 'text-[#5eead4]' : ''}`} /><span className="truncate">{w.owner}</span></> : <span>nobody on it</span>}
      </span>
      {live?.doing && w.status !== 'done' && <span className="line-clamp-1 w-full text-2xs text-fg/75" data-testid="progress-live">now: {live.doing}</span>}
      {w.status === 'in_progress' && e && !live?.doing && (
        <span className="w-full truncate text-2xs text-dim" data-testid="progress-report" title={e.text}>
          {relTime(e.at)}{e.files?.length ? <> · <span data-testid="progress-files" title={e.files.join('\n')}>{e.files.map((f) => <span key={f} className="hidden">{f}</span>)}<FileText size={10} className="inline" /> {e.files.length} file{e.files.length === 1 ? '' : 's'}</span></> : null}
        </span>
      )}
      {w.status === 'blocked' && <span className="line-clamp-2 w-full text-2xs text-[#e0736b]" data-testid="progress-blocked">on: {(w.thread ?? []).slice(-1)[0]?.text ?? 'no note saying on what (WRK-9)'}</span>}
      {w.status === 'planned' && w.place && <span className="line-clamp-1 w-full text-2xs text-mute" data-testid="progress-asked">asked on <span className="font-mono">{w.place.module}{w.place.block ? ` · ${w.place.block}` : ''}</span></span>}
      {w.status === 'review' && <span className="inline-flex items-center gap-1 text-2xs text-[#f2b450]"><Eye size={11} />waiting for your review</span>}
      {ix && <OriginBadge o={itemOrigin(ix, w)} />}
    </button>
  );
}

function Questions({ items }: { items: WorkItem[] }) {
  const qs = items.flatMap((i) => (i.thread ?? []).map((e, k) => ({ i, e, before: (i.thread ?? [])[k - 1] })).filter((x) => x.e.kind === 'question' && x.e.open));
  if (!qs.length) return null;
  return (
    <div className="mt-2">
      <div className="mb-1 px-1 text-2xs font-medium uppercase tracking-[0.08em] text-[#f2b450]">Open questions · {qs.length}</div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
        {qs.map(({ i, e, before }) => (
          <button key={`${i.id}-${e.at}`} onClick={() => goItem(i.id)} data-testid="progress-question" className="fx-row flex w-full min-w-0 items-start gap-2 px-2.5 py-1.5 text-left">
            <CircleHelp size={13} className="mt-0.5 shrink-0 text-[#f2b450]" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-fg/90">{e.text}</span>
              <span className="block truncate text-2xs text-dim">{e.from} · {relTime(e.at)} · re: {i.id} {i.title}{before ? ` — after: “${before.text}”` : ''}</span>
            </span>
            <ChevronRight size={13} className="fx-chev mt-0.5" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** One release: a header with its progress, then the small lane diagram of its items. */
function ReleaseGroup({ id, title, status, items, phone }: { id: string; title: string; status?: string; items: WorkItem[]; phone: boolean }) {
  const done = items.filter((w) => w.status === 'done').length;
  const lanes = LANES.filter((l) => l.id !== 'done' || items.some((w) => l.has(w.status)));
  return (
    <section className="rounded-2xl border border-line bg-black/15 p-3" data-testid="progress-release" data-release={id}>
      <div className="flex items-center gap-2">
        <Package size={14} className="shrink-0 text-dim" />
        <span className="min-w-0 truncate text-[14px] font-semibold text-fg">{title}</span>
        {id !== '-' && <span className="shrink-0 font-mono text-2xs text-dim">{id}</span>}
        {status && <span className="fx-status-chip ml-auto shrink-0" style={{ ['--sc' as string]: statusColor(status) }}>{statusLabel(status)}</span>}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]" data-testid="progress-bar">
          {['done', 'review', 'in_progress', 'blocked'].map((st) => {
            const n = items.filter((w) => w.status === st).length;
            return n ? <span key={st} style={{ width: `${(100 * n) / Math.max(1, items.length)}%`, background: statusColor(st) }} /> : null;
          })}
        </div>
        <span className="shrink-0 text-2xs text-dim">{done}/{items.length} done</span>
      </div>
      <div className={`mt-2.5 grid gap-2 ${phone ? 'grid-cols-1' : ''}`} style={phone ? undefined : { gridTemplateColumns: `repeat(${lanes.length}, minmax(0, 1fr))` }} data-testid="progress-diagram">
        {lanes.map((l, k) => {
          const its = items.filter((w) => l.has(w.status));
          return (
            <div key={l.id} className="min-w-0 rounded-xl bg-black/20 p-1.5" data-lane={l.id}>
              <div className="mb-1.5 flex items-center gap-1 px-1 text-2xs font-medium uppercase tracking-[0.06em] text-dim">
                {l.label}<span className="font-normal normal-case tracking-normal">· {its.length}</span>
                {!phone && k < lanes.length - 1 && <ArrowRight size={11} className="ml-auto text-dim/70" aria-hidden />}
              </div>
              <div className="grid gap-1.5">
                {its.map((w) => <ItemBlock key={w.id} w={w} />)}
                {its.length === 0 && <div className="rounded-lg border border-dashed border-line px-2 py-2.5 text-center text-2xs text-dim">none</div>}
              </div>
            </div>
          );
        })}
      </div>
      <Questions items={items} />
    </section>
  );
}

function Fold({ title, n, testid, children }: { title: string; n: number; testid: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!n) return null;
  return (
    <div data-testid={testid} data-open={open ? '1' : '0'}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} data-testid={`${testid}-toggle`} className="fx-row flex min-h-[38px] w-full items-center gap-2 px-2 text-left text-xs text-mute hover:text-fg">
        <ChevronRight size={13} className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="font-medium">{title}</span><span className="text-dim">· {n}</span>
      </button>
      {open && <div className="mt-1.5 grid gap-2.5">{children}</div>}
    </div>
  );
}

export function ProgressPanel() {
  const ix = useStore((s) => s.ix)!;
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  const phone = useIsPhone();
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

  const all = ix.model.work.items;
  const rels = ix.model.work.releases;
  const of = (r: { items?: string[] }) => (r.items ?? []).map((id) => ix.workItem(id)).filter(Boolean) as WorkItem[];
  const running = rels.filter((r) => r.status === 'in_progress' || r.status === 'locked');
  const planned = rels.filter((r) => r.status === 'planning');
  const loose = all.filter((w) => w.status !== 'done' && !rels.some((r) => (r.items ?? []).includes(w.id)));
  return (
    <div ref={ref} className={`fixed z-[60] flex flex-col overflow-hidden border border-line bg-s2 shadow-pop ${phone ? 'inset-x-0 bottom-0 top-12 rounded-t-xl' : 'bottom-3 right-3 top-14 w-[min(760px,calc(100vw-24px))] rounded-xl'}`} data-testid="progress-panel" role="dialog" aria-label="Release progress">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <Activity size={14} className="text-[#5eead4]" />
        <span className="text-sm font-medium">Release progress</span>
        <span className="text-xs text-dim">live · {running.length} in progress</span>
        <IconButton label="Close" className="ml-auto -mr-1" onClick={() => set({ panel: null })}><X size={14} /></IconButton>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        {running.length === 0 && <div className="px-3 py-6 text-center text-sm text-mute">No release in progress.</div>}
        {running.map((r) => <ReleaseGroup key={r.id} id={r.id} title={r.title} status={r.status} items={of(r)} phone={phone} />)}
        <Fold title="Planned releases" n={planned.length} testid="progress-planned">
          {planned.map((r) => <ReleaseGroup key={r.id} id={r.id} title={r.title} status={r.status} items={of(r)} phone={phone} />)}
        </Fold>
        <Fold title="Not in a release" n={loose.length} testid="progress-loose">
          <ReleaseGroup id="-" title="Not in a release" items={loose} phone={phone} />
        </Fold>
      </div>
    </div>
  );
}
