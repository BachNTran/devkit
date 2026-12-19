// WI-0066: on a module page, one line saying where the module belongs and what it is wired to: up to its
// parent, its repo and layer, its siblings (previous / next), the modules it uses and the modules using it, and
// the way down into its children. Each part opens with one click; keys: h up, o down, K / J previous / next sibling.
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import { useStore, useCurrent } from '../store';
import { related } from '../lib/related';
import { moduleOrigin } from '../lib/origin';
import { layerColor } from '../lib/theme';
import { useIsPhone } from '../lib/hooks';
import { IconButton, Kbd, LayerChip, OriginBadge } from './bits';
import type { ModuleView } from '../types';

function Menu({ label, n, testid, items, icon }: { label: string; n: number; testid: string; items: { m: ModuleView; via?: string }[]; icon?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useStore((s) => s.navigate);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [open]);
  if (!n) return <span className="fx-flat shrink-0 px-1" data-testid={testid} data-n="0">{icon}{label} <span className="text-dim">0</span></span>;
  return (
    <div ref={ref} className="relative shrink-0">
      <button className={`fx-btn !h-7 ${open ? 'is-on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} data-testid={testid} data-n={n}>
        {icon}{label} <span className="text-[#5eead4]">{n}</span><ChevronDown size={12} className="text-dim" />
      </button>
      {open && (
        <div className="absolute left-0 top-9 z-50 w-[min(340px,calc(100vw-24px))] rounded-xl border border-line bg-s2 p-1.5 shadow-pop" data-testid={`${testid}-list`}>
          {items.map(({ m, via }) => (
            <button key={m.id} onClick={() => { setOpen(false); navigate({ module: m.id, facet: '' }); }} data-module={m.id}
              className="fx-row flex min-h-[40px] w-full items-center gap-2 px-2.5 text-left text-sm">
              <span className="h-4 w-[3px] shrink-0 rounded-full" style={{ background: layerColor(m.layer) }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-fg/90">{m.title}</span>
                {via && <span className="block truncate font-mono text-2xs text-dim">{via}</span>}
              </span>
              <ChevronRight size={14} className="fx-chev" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ContextBar() {
  const ix = useStore((s) => s.ix)!;
  const navigate = useStore((s) => s.navigate);
  const { mod } = useCurrent();
  const phone = useIsPhone();
  if (!mod || !mod.parent) return null; // the workspace root has nothing above or beside it
  if (phone) return null; // phones: ContextButton in the module header
  const r = related(ix, mod.id);
  if (!r) return null;
  const parent = ix.model.modules[mod.parent];
  const repoRoot = r.chain.find((m) => m.kind === 'repo') ?? (mod.kind === 'repo' ? mod : undefined);
  const i = r.siblings.findIndex((s) => s.id === mod.id);
  const step = (d: 1 | -1) => r.siblings[(i + d + r.siblings.length) % r.siblings.length];
  const children = mod.children.map((c) => ix.model.modules[c]).filter(Boolean) as ModuleView[];
  return (
    <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-line bg-bg px-4 text-xs" data-testid="context-bar" aria-label="Where this module belongs">
      {parent && (
        <button className="fx-btn !h-7 shrink-0" onClick={() => navigate({ module: parent.id, facet: '' })} data-testid="ctx-up" title={`Up to ${parent.title} (h)`}>
          <ArrowUp size={12} className="text-dim" /><span className="max-w-[160px] truncate">{parent.title}</span>{!phone && <Kbd>h</Kbd>}
        </button>
      )}
      <span className="fx-flat shrink-0 gap-1.5 px-1" data-testid="ctx-place">
        {repoRoot && repoRoot.id !== mod.id && <span className="text-mute">in <span className="text-fg/85">{repoRoot.title}</span></span>}
        {mod.layer !== 'workspace' && <LayerChip layer={mod.layer} />}
      </span>
      {r.siblings.length > 1 && (
        <span className="flex shrink-0 items-center gap-0.5" data-testid="ctx-siblings">
          <button className="fx-btn !h-7 !px-1.5" onClick={() => navigate({ module: step(-1).id, facet: '' })} aria-label={`Previous sibling: ${step(-1).title} (K)`} title={`${step(-1).title} (K)`} data-testid="ctx-prev"><ChevronLeft size={13} /></button>
          <span className="px-1 text-dim" title="position among its siblings">{i + 1} of {r.siblings.length}</span>
          <button className="fx-btn !h-7 !px-1.5" onClick={() => navigate({ module: step(1).id, facet: '' })} aria-label={`Next sibling: ${step(1).title} (J)`} title={`${step(1).title} (J)`} data-testid="ctx-next"><ChevronRight size={13} /></button>
        </span>
      )}
      <span className="mx-0.5 h-4 w-px shrink-0 bg-line2" aria-hidden />
      <Menu label="Uses" n={r.uses.length} testid="ctx-uses" items={r.uses} />
      <Menu label="Used by" n={r.usedBy.length} testid="ctx-usedby" items={r.usedBy} />
      <Menu label="Inside" n={children.length} testid="ctx-down" items={children.map((m) => ({ m, via: m.kind }))} icon={<ArrowDown size={12} className="text-dim" />} />
    </div>
  );
}

/** Phones: the same context behind one button in the module header, as a list of full-width rows (40 px targets),
 *  so the canvas keeps its height. */
export function ContextButton() {
  const ix = useStore((s) => s.ix)!;
  const navigate = useStore((s) => s.navigate);
  const { mod } = useCurrent();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [mod?.id]);
  if (!mod || !mod.parent) return null;
  const r = related(ix, mod.id);
  if (!r) return null;
  const parent = ix.model.modules[mod.parent];
  const repoRoot = r.chain.find((m) => m.kind === 'repo');
  const children = mod.children.map((c) => ix.model.modules[c]).filter(Boolean) as ModuleView[];
  const row = (m: ModuleView, sub?: string, icon?: React.ReactNode) => (
    <button key={m.id} onClick={() => navigate({ module: m.id, facet: '' })} data-module={m.id} className="fx-row flex min-h-[44px] w-full items-center gap-2.5 px-3 text-left text-sm">
      {icon ?? <span className="h-4 w-[3px] shrink-0 rounded-full" style={{ background: layerColor(m.layer) }} />}
      <span className="min-w-0 flex-1"><span className="block truncate text-fg/90">{m.title}</span>{sub && <span className="block truncate font-mono text-2xs text-dim">{sub}</span>}</span>
      <ChevronRight size={15} className="fx-chev" />
    </button>
  );
  const H = ({ children: c }: { children: React.ReactNode }) => <div className="px-3 pb-1 pt-3 text-2xs font-medium uppercase tracking-[0.08em] text-dim">{c}</div>;
  return (
    <>
      <IconButton label="Where it belongs" data-testid="context-open" onClick={() => setOpen(!open)} aria-expanded={open}><Compass size={17} /></IconButton>
      {open && (
        <div className="fixed inset-x-0 bottom-0 top-[96px] z-40 overflow-y-auto border-t border-line2 bg-s1 pb-6" data-testid="context-bar" role="dialog" aria-label="Where this module belongs">
          <div className="flex items-center gap-2 px-3 pt-2">
            <OriginBadge o={moduleOrigin(ix, mod.id)} />
            {repoRoot && <span className="text-xs text-mute">in <span className="text-fg/85">{repoRoot.title}</span></span>}
            {mod.layer !== 'workspace' && <LayerChip layer={mod.layer} />}
            <IconButton label="Close" className="ml-auto" onClick={() => setOpen(false)}><X size={17} /></IconButton>
          </div>
          {parent && <><H>Up</H>{row(parent, parent.kind, <ArrowUp size={15} className="shrink-0 text-dim" />)}</>}
          {r.siblings.length > 1 && <><H>Beside it · {r.siblings.length}</H>{r.siblings.filter((s) => s.id !== mod.id).map((s) => row(s, s.kind))}</>}
          <H>Uses · {r.uses.length}</H>{r.uses.map((u) => row(u.m, u.via))}
          <H>Used by · {r.usedBy.length}</H>{r.usedBy.map((u) => row(u.m, u.via))}
          {children.length > 0 && <><H>Inside · {children.length}</H>{children.map((c) => row(c, c.kind, <ArrowDown size={15} className="shrink-0 text-dim" />))}</>}
        </div>
      )}
    </>
  );
}
