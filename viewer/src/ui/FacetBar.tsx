import { useEffect, useRef } from 'react';
import { ChevronRight, Info, Sparkles, Eye } from 'lucide-react';
import { useStore, useCurrent, reviewQueue } from '../store';
import { viewpointIcon, REVIEW, statusColor, statusLabel } from '../lib/theme';
import { useIsPhone } from '../lib/hooks';
import { Dot, IconButton, OriginBadge } from './bits';
import { moduleOrigin } from '../lib/origin';
import { ContextButton } from './ContextBar';

export function FacetSwitcher() {
  const { mod, facet } = useCurrent();
  const navigate = useStore((s) => s.navigate);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-active="1"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [facet?.id, mod?.id]);
  if (!mod) return null;
  const authored = mod.facets.filter((f) => !f.derived);
  const derived = mod.facets.filter((f) => f.derived);
  const pill = (f: (typeof mod.facets)[number]) => {
    const I = viewpointIcon(f.viewpoint);
    const active = f.id === facet?.id;
    return (
      <button
        key={f.id}
        role="tab"
        aria-selected={active}
        data-active={active ? '1' : '0'}
        data-testid={`facet-${f.id}`}
        data-pick={`facet:${mod.id}#${f.id}`}
        data-pick-label={`${mod.title} · ${f.title}`}
        onClick={() => navigate({ module: mod.id, facet: f.id })}
        title={f.derived ? `${f.title} — derived from the module's files` : f.summary ?? f.title}
        className={`relative flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-colors md:h-8 ${
          active ? 'bg-white/[0.09] text-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]' : 'text-mute hover:bg-white/[0.04] hover:text-fg'
        }`}
      >
        <I size={14} className={active ? 'text-fg' : 'text-dim'} />
        <span className="whitespace-nowrap">{f.title}</span>
        {f.derived && <Sparkles size={10} className="text-dim" aria-label="auto" />}
      </button>
    );
  };
  return (
    <div className="relative shrink-0 border-b border-line bg-bg">
      <div ref={ref} role="tablist" aria-label="Facets" className="no-scrollbar flex scroll-px-3 items-center gap-1 overflow-x-auto px-2 py-1 md:px-3 md:py-1.5">
        {mod.facets.length === 0 && <span className="px-2 text-sm text-dim">No facets</span>}
        {authored.map(pill)}
        {authored.length > 0 && derived.length > 0 && <span className="mx-1.5 h-4 w-px shrink-0 bg-line2" aria-hidden />}
        {derived.map(pill)}
        <span className="w-2 shrink-0" />
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-bg to-transparent" />
    </div>
  );
}

export function ModuleHeader() {
  const { mod, facet } = useCurrent();
  const approvals = useStore((s) => s.approvals);
  const ix = useStore((s) => s.ix);
  const reviewIdx = useStore((s) => s.reviewIdx);
  const set = useStore((s) => s.set);
  const select = useStore((s) => s.select);
  const focusNode = useStore((s) => s.focusNode);
  const phone = useIsPhone();
  if (!mod) return null;
  const queue = reviewQueue(approvals, mod.id, facet);
  const step = () => {
    if (!queue.length) return;
    const i = reviewIdx % queue.length;
    const n = queue[i];
    select(n.id);
    focusNode(n.id);
    set({ reviewIdx: i + 1 });
  };
  const summary = facet?.summary ?? mod.summary;
  const origin = ix ? moduleOrigin(ix, mod.id) : undefined;
  // DIA-17: one line on desktop — the title, what this view shows, and the one action (review); kind, layer and
  // hash are in the module popup
  if (!phone)
    return (
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-bg px-4" data-testid="module-header">
        <h1 className="min-w-0 max-w-[45%] shrink-0 truncate text-[15px] font-semibold tracking-tight text-fg" title={mod.title}>{mod.title}</h1>
        <OriginBadge o={origin} />
        <p className="min-w-0 flex-1 truncate text-sm text-mute" title={summary}>{summary}</p>
        <div className="flex shrink-0 items-center gap-2">
          {mod.status !== 'none' && (
            <span className="fx-flat" data-testid="module-status"><Dot c={statusColor(mod.status)} size={6} />{statusLabel(mod.status)}</span>
          )}
          {queue.length > 0 && (
            <button onClick={step} data-testid="review-chip" className="fx-btn" style={{ borderColor: `${REVIEW}66`, color: REVIEW }}>
              <Eye size={13} />
              {queue.length} to review
              <ChevronRight size={13} className="opacity-70" />
            </button>
          )}
        </div>
      </div>
    );
  return (
    <div className="shrink-0 border-b border-line bg-bg py-2 pl-4 pr-2" data-testid="module-header">
      <div className="flex items-center gap-2">
        <h1 className="line-clamp-2 min-w-0 text-[14px] font-semibold leading-[18px] tracking-tight text-fg" title={mod.title}>{mod.title}</h1>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {queue.length > 0 && (
            <button onClick={step} data-testid="review-chip"
              className="fx-btn !h-10 !rounded-full !px-3" style={{ borderColor: `${REVIEW}66`, color: REVIEW }}>
              <Eye size={13} />
              {queue.length} to review
            </button>
          )}
          <ContextButton />
          <IconButton label="Module info" data-testid="info" onClick={() => { select(null); set({ info: true }); }}><Info size={17} /></IconButton>
        </div>
      </div>
      <div className="mt-0.5 flex items-center gap-2">
        {!mod.parent && <OriginBadge o={origin} />}
        {mod.status !== 'none' && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-fg/80" data-testid="module-status">
            <Dot c={statusColor(mod.status)} size={6} />{statusLabel(mod.status)}
            <span className="text-dim">·</span>
          </span>
        )}
        <p className="min-w-0 flex-1 truncate text-sm text-mute" title={summary}>{summary}</p>
      </div>
    </div>
  );
}
