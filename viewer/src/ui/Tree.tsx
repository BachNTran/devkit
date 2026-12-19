import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, CircleHelp, X, Eye, Sparkles, Check, MessageSquare, Plus, Pencil, Trash2, Clock, Minus } from 'lucide-react';
import { useStore } from '../store';
import { layerColor, statusColor, STATUS } from '../lib/theme';
import { changedUnder } from '../lib/model';
import { Dot, IconButton, Mark, OriginBadge } from './bits';
import { moduleOrigin } from '../lib/origin';
import { shapePath, type Shape } from '../lib/shapes';
import { StatusCluster, QuickLinks, KitVersion } from './PrimaryBar';
import { FolderGit2 } from 'lucide-react';

function TreeRow({ id, depth, open, toggle }: { id: string; depth: number; open: Set<string>; toggle: (id: string) => void }) {
  const ix = useStore((s) => s.ix)!;
  const current = useStore((s) => s.module);
  const navigate = useStore((s) => s.navigate);
  const m = ix.model.modules[id];
  if (!m) return null;
  const changed = changedUnder(ix, id).reduce((n, x) => n + x.files, 0);
  const isOpen = open.has(id);
  const origin = moduleOrigin(ix, id);
  const parentOrigin = moduleOrigin(ix, m.parent);
  const active = current === id;
  return (
    <>
      <div
        className={`fx-row group flex h-10 items-center pr-2 text-sm md:h-[32px] ${active ? 'is-on' : 'text-mute hover:text-fg'}`}
        style={{ paddingLeft: 4 + depth * 14 }}
      >
        <button
          aria-label={isOpen ? 'Collapse' : 'Expand'}
          onClick={() => toggle(id)}
          className={`grid h-7 w-6 shrink-0 place-items-center text-dim ${m.children.length ? '' : 'invisible'}`}
        >
          <ChevronRight size={13} className={`transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
        </button>
        <button className="flex h-full min-w-0 flex-1 items-center gap-2 text-left" data-testid={`tree-${id}`} data-pick={`module:${id}`} data-pick-label={m.title} onClick={() => navigate({ module: id, facet: '' })} title={m.id}>
          <Dot c={layerColor(m.layer)} size={6} />
          <span className="truncate">{m.title}</span>
          <span className="ml-auto flex items-center gap-1.5 pl-2">
            {origin && origin !== parentOrigin && <OriginBadge o={origin} />}
            {changed > 0 && <span className="rounded px-1 text-2xs text-[#f2b450]" title={`${changed} file${changed === 1 ? '' : 's'} changed since approval, here or inside`}>{changed}</span>}
            {m.status !== 'none' && <Dot c={statusColor(m.status)} size={6} />}
          </span>
        </button>
      </div>
      {isOpen && m.children.map((c) => <TreeRow key={c} id={c} depth={depth + 1} open={open} toggle={toggle} />)}
    </>
  );
}

function TreeBody() {
  const ix = useStore((s) => s.ix)!;
  const current = useStore((s) => s.module);
  const [open, setOpen] = useState<Set<string>>(() => new Set([ix.root]));
  // always reveal the current module
  useEffect(() => {
    setOpen((o) => {
      const n = new Set(o);
      for (const m of ix.path(current)) n.add(m.id);
      return n;
    });
  }, [current, ix]);
  const toggle = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        <div className="mb-1 px-2 text-2xs font-medium uppercase tracking-[0.08em] text-dim">Modules</div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-px"><TreeRow id={ix.root} depth={0} open={open} toggle={toggle} /></div>
      </div>
      <Legend />
    </div>
  );
}

/** Kind default shapes (DIA-11); a block's `style` may pick any other from the same set. */
const LEGEND_SHAPES: [Shape, string][] = [
  ['diamond', 'decision'], ['cylinder', 'store'], ['parallelogram', 'data'], ['document', 'doc'], ['note', 'note'], ['hexagon', 'ISR'],
  ['queue', 'queue'], ['cloud', 'cloud'], ['circle', 'circle'],
];

/** DIA-10: every colour and icon on a block, explained. Colour always comes with an icon, shape or word. */
function Legend() {
  const keys = ['verified', 'partial', 'stale', 'failed', 'unverified', 'none'];
  const H = ({ children }: { children: React.ReactNode }) => <div className="mb-1.5 mt-3 text-2xs font-medium uppercase tracking-[0.08em] text-dim first:mt-0">{children}</div>;
  const Row = ({ k, mark, children }: { k: string; mark: React.ReactNode; children: React.ReactNode }) => (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-mute" data-legend={k}><span className="grid w-[26px] shrink-0 place-items-center">{mark}</span><span className="truncate">{children}</span></span>
  );
  const open = useStore((s) => s.legend);
  const set = useStore((s) => s.set);
  return (
    <div className={`shrink-0 border-t border-line ${open ? 'max-h-[52%] overflow-y-auto' : ''}`} data-testid="legend" data-open={open ? '1' : '0'}>
      <button onClick={() => set({ legend: !open })} aria-expanded={open} data-testid="legend-toggle"
        className="fx-row m-1.5 flex h-9 w-[calc(100%-12px)] items-center gap-2 px-2 text-left text-xs text-mute hover:text-fg">
        <CircleHelp size={14} className="text-dim" />
        <span className="font-medium">Legend</span>
        <span className="text-dim">marks, shapes, status</span>
        <ChevronRight size={14} className={`fx-chev transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && <div className="px-3 pb-3">
      <H>Block</H>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        <Row k="changed" mark={<span className="fx-badge fx-badge-changed !h-[15px] !px-1"><Eye size={9} strokeWidth={2.6} /></span>}>changed</Row>
        <Row k="new" mark={<span className="fx-badge fx-badge-new !h-[15px] !px-1"><Sparkles size={9} strokeWidth={2.6} /></span>}>new</Row>
        <Row k="approved" mark={<span className="fx-mark fx-mark-ok"><Check size={10} strokeWidth={3} /></span>}>approved</Row>
        <Row k="feedback" mark={<span className="fx-mark fx-mark-fb !px-1"><MessageSquare size={9} strokeWidth={2.4} />2</span>}>feedback</Row>
        <Row k="draft-added" mark={<span className="fx-mark fx-mark-draft"><Plus size={10} strokeWidth={2.6} /></span>}>added</Row>
        <Row k="draft-edited" mark={<span className="fx-mark fx-mark-draft"><Pencil size={10} strokeWidth={2.6} /></span>}>edited</Row>
        <Row k="draft-removed" mark={<span className="fx-mark fx-mark-draft fx-mark-draft-removed"><Trash2 size={10} strokeWidth={2.6} /></span>}>removed</Row>
        <Row k="draft-link" mark={<svg width="26" height="8" aria-hidden><line x1="1" y1="4" x2="25" y2="4" stroke="#d8c79a" strokeWidth="1.6" strokeDasharray="5 4" /></svg>}>draft link</Row>
      </div>
      <div className="mt-1.5 text-2xs leading-4 text-dim">Edge: amber = changed, dashed mint = new, dashed sand = draft. Derived facets show no review marks. Right-click a block for actions.</div>
      <H>Shape</H>
      <div className="grid grid-cols-3 gap-x-1.5 gap-y-1.5">
        {LEGEND_SHAPES.map(([shape, label]) => {
          const { d, extra } = shapePath(shape, 20, 13);
          return (
            <span key={shape} className="flex min-w-0 items-center gap-1 text-2xs text-mute" data-legend={`shape-${shape}`}>
              <svg width="20" height="13" className="shrink-0 overflow-visible" aria-hidden>
                <path d={d} fill="none" stroke="#93a299" strokeWidth="1" />
                {extra && <path d={extra} fill="none" stroke="#93a299" strokeWidth="1" />}
              </svg>
              <span className="truncate">{label}</span>
            </span>
          );
        })}
      </div>
      <H>Status</H>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        {keys.map((k) => (
          <span key={k} className="flex items-center gap-1.5 text-xs text-mute" data-legend={`status-${k}`}><Dot c={STATUS[k].c} size={6} />{STATUS[k].label}</span>
        ))}
        <span className="flex items-center gap-1.5 text-xs text-mute" data-legend="test-pass"><Check size={11} strokeWidth={2.6} color={STATUS.pass.c} />test pass</span>
        <span className="flex items-center gap-1.5 text-xs text-mute" data-legend="test-fail"><X size={11} strokeWidth={2.6} color={STATUS.fail.c} />test fail</span>
        <span className="flex items-center gap-1.5 text-xs text-mute" data-legend="test-stale"><Clock size={11} color={STATUS.stale.c} />test stale</span>
        <span className="flex items-center gap-1.5 text-xs text-mute" data-legend="test-notrun"><Minus size={11} color={STATUS['not-run'].c} />not run</span>
      </div>
      <H>Origin</H>
      <div className="flex flex-wrap items-center gap-2 text-xs text-mute" data-legend="origin"><OriginBadge o="devkit" /><OriginBadge o="content" /><span>who a module belongs to</span></div>
      <H>Layer</H>
      <div className="flex flex-wrap gap-x-3 gap-y-1.5">
        {['foundation', 'platform', 'product'].map((k) => (
          <span key={k} className="flex items-center gap-1.5 text-xs text-mute"><span className="inline-block h-[11px] w-[3px] rounded-full" style={{ background: layerColor(k) }} />{k}</span>
        ))}
      </div>
      </div>}
    </div>
  );
}

export function Rail() {
  const rail = useStore((s) => s.rail);
  return (
    <AnimatePresence initial={false}>
      {rail && (
        <motion.aside
          key="rail"
          initial={{ width: 0, opacity: 0 }} animate={{ width: 248, opacity: 1 }} exit={{ width: 0, opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="h-full shrink-0 overflow-hidden border-r border-line bg-[#0e1311]"
          aria-label="Module tree"
        >
          <div className="h-full w-[248px]"><TreeBody /></div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

export function Drawer() {
  const open = useStore((s) => s.drawer);
  const set = useStore((s) => s.set);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" className="fixed inset-0 z-40 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => set({ drawer: false })} />
          <motion.aside
            key="drawer"
            className="fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[340px] flex-col border-r border-line bg-s1 shadow-pop"
            initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
            drag="x" dragConstraints={{ left: -400, right: 0 }} dragElastic={0.05}
            onDragEnd={(_, i) => { if (i.offset.x < -80 || i.velocity.x < -400) set({ drawer: false }); }}
            data-testid="drawer"
          >
            <div className="flex h-12 items-center border-b border-line pl-4 pr-2">
              <Mark />
              <span className="ml-2"><KitVersion /></span>
              <IconButton label="Close" className="ml-auto" onClick={() => set({ drawer: false })}><X size={17} /></IconButton>
            </div>
            <div className="shrink-0 border-b border-line px-3 py-2.5" data-testid="drawer-status">
              <StatusCluster wrap />
            </div>
            <details className="group shrink-0 border-b border-line" data-testid="drawer-repos">
              <summary className="fx-row m-1.5 flex h-10 cursor-pointer list-none items-center gap-2 px-2 text-sm text-mute hover:text-fg">
                <FolderGit2 size={14} className="text-dim" /> Repos and get started
                <ChevronRight size={14} className="fx-chev transition-transform group-open:rotate-90" />
              </summary>
              <div className="px-1.5 pb-2"><QuickLinks /></div>
            </details>
            <div className="min-h-0 flex-1"><TreeBody /></div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
