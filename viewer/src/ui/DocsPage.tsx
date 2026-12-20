// WI-0068, DOC-14: the Docs page — the owner-arranged docs tree (SPEC §5.4) on the left, the doc and its module's
// diagram beside it. Desktop: three panels resized by drag handles, doc or diagram in the centre, the layout
// remembered in this browser; Arrange mode drags, renames and adds groups through the engine. Phone: the tree
// is a drawer and one panel shows at a time.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeftRight, ChevronRight, FileText, FolderPlus, ListTree, Network, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useStore, useCurrent } from '../store';
import { useIsPhone } from '../lib/hooks';
import { load, save } from '../store/persist';
import { postDocsTree } from '../lib/source';
import { dropOps, filterTree, groupKey, inside, leaves, pathTo, WORKSPACE_TOP, type Container, type DocsTreeOp, type Drag } from '../lib/docs';
import { moduleOrigin } from '../lib/origin';
import { Canvas } from '../canvas/Canvas';
import { IconButton, Md, OriginBadge } from './bits';
import { PageShell } from './PrimaryBar';
import { RelatedGraph } from './RelatedGraph';
import type { GNode } from '../lib/docgraph';
import type { DocsGroup, DocsLeaf, DocsNode } from '../types';

const LAYOUT_KEY = 'devkit.docs.layout.v1';
interface Layout { tree: number; side: number; centre: 'doc' | 'diagram' }
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function DocsPage() {
  const ix = useStore((s) => s.ix)!;
  const docs = ix.model.docs ?? [];
  const current = useStore((s) => s.doc);
  const live = useStore((s) => s.live);
  const set = useStore((s) => s.set);
  const phone = useIsPhone();
  const all = useMemo(() => leaves(docs), [docs]);
  const leaf = all.find((l) => l.path === current);
  const [lay, setLay] = useState<Layout>(() => {
    const l = load<Partial<Layout>>(LAYOUT_KEY, {});
    return { tree: clamp(Number(l.tree) || 280, 180, 520), side: clamp(Number(l.side) || 460, 260, 1100), centre: l.centre === 'diagram' ? 'diagram' : 'doc' };
  });
  useEffect(() => save(LAYOUT_KEY, lay), [lay]);
  // the diagram re-fits its panel once the doc, the swap or a resize has settled
  useEffect(() => { const t = setTimeout(() => useStore.getState().fit(), 350); return () => clearTimeout(t); }, [current, lay, phone]);
  const [drawer, setDrawer] = useState(false);
  const [view, setView] = useState<'doc' | 'diagram'>('doc'); // phone: the one panel shown

  const pick = (l: DocsLeaf) => {
    const v = ix.resolveView(l.module, '');
    set({ doc: l.path, ...(v ? { module: v.module, facet: v.facet, selected: null } : {}) });
    setDrawer(false);
  };
  // on opening: the doc of the module you came from, else the last doc, else the first; the diagram follows the
  // doc's module. A layout effect, so it lands in the same history entry as opening the page (lib/history
  // records one entry per burst of store changes). Later, a doc that left the tree falls back to the first.
  useLayoutEffect(() => {
    const mod = ix.model.modules[useStore.getState().module];
    const own = mod?.readmeFile ? (mod.path ? `${mod.path}/` : '') + mod.readmeFile : '';
    const to = all.find((l) => l.path === own) ?? leaf ?? all[0];
    if (to) pick(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!leaf && current && all.length) pick(all[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaf, all]);

  const [related, setRelated] = useState(false); // phone: the graph sheet
  const open = (to: NonNullable<GNode['open']>) => {
    const l = 'doc' in to ? all.find((x) => x.path === to.doc) : undefined;
    if (l) pick(l); else if ('module' in to) useStore.getState().navigate({ module: to.module, facet: '' });
    setRelated(false);
  };
  const tree = <DocsTree docs={docs} current={current} onPick={pick} canEdit={live && !phone} />;
  const doc = <DocPanel leaf={leaf} onOpen={open} graph={!phone} />;
  const diagram = <DiagramPanel />;

  if (phone)
    return (
      <PageShell title="Docs" testid="docs-page">
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-2 py-1.5">
          <button className="fx-btn !h-10" onClick={() => setDrawer(true)} data-testid="docs-contents" aria-expanded={drawer}>
            <ListTree size={15} /> Contents
          </button>
          {leaf && <button className="fx-btn !h-10" onClick={() => setRelated(true)} data-testid="docs-related"><Network size={15} /> Related</button>}
          <div role="tablist" aria-label="Panel" className="ml-auto flex rounded-lg border border-line2 p-0.5">
            {(['doc', 'diagram'] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} data-testid={`docs-view-${v}`}
                className={`h-9 rounded-md px-3 text-sm ${view === v ? 'bg-white/[0.08] text-fg' : 'text-mute'}`}>{v === 'doc' ? 'Doc' : 'Diagram'}</button>
            ))}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col" data-testid="docs-layout" data-panels="1">{view === 'doc' ? doc : diagram}</div>
        {related && leaf && (
          <div className="fixed inset-0 z-50 flex flex-col bg-s1" data-testid="docs-related-sheet">
            <div className="flex h-12 shrink-0 items-center border-b border-line pl-4 pr-2 text-sm font-medium text-fg">
              Related
              <IconButton label="Close" className="ml-auto" onClick={() => setRelated(false)}><X size={17} /></IconButton>
            </div>
            <div className="p-3"><RelatedGraph modId={leaf.module} leaf={leaf} onOpen={open} /></div>
          </div>
        )}
        <AnimatePresence>
          {drawer && (
            <>
              <motion.div key="scrim" className="fixed inset-0 z-40 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
              <motion.aside key="drawer" data-testid="docs-drawer" aria-label="Docs contents"
                className="fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[340px] flex-col border-r border-line bg-s1 shadow-pop"
                initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}>
                <div className="flex h-12 shrink-0 items-center border-b border-line pl-4 pr-2 text-sm font-medium text-fg">
                  Contents
                  <IconButton label="Close" className="ml-auto" onClick={() => setDrawer(false)}><X size={17} /></IconButton>
                </div>
                {tree}
              </motion.aside>
            </>
          )}
        </AnimatePresence>
      </PageShell>
    );

  const centreIsDoc = lay.centre === 'doc';
  return (
    <PageShell title="Docs" sub="arranged by you; agents use the same tree" testid="docs-page">
      <div className="flex min-h-0 flex-1" data-testid="docs-layout" data-centre={lay.centre} data-panels="3">
        <div className="flex shrink-0 flex-col border-r border-line" style={{ width: lay.tree }} data-testid="docs-tree-panel">{tree}</div>
        <Handle label="Resize the docs tree" testid="docs-handle-tree" onMove={(dx) => setLay((l) => ({ ...l, tree: clamp(l.tree + dx, 180, 520) }))} />
        <div className="flex min-h-0 min-w-[280px] flex-1 flex-col" data-slot="centre">{centreIsDoc ? doc : diagram}</div>
        <Handle label="Resize the side panel" testid="docs-handle-side" onMove={(dx) => setLay((l) => ({ ...l, side: clamp(l.side - dx, 260, 1100) }))} />
        <div className="relative flex shrink-0 flex-col border-l border-line" style={{ width: lay.side }} data-slot="side" data-testid="docs-side-panel">
          <button className="fx-btn absolute right-2 top-1.5 z-10" onClick={() => setLay((l) => ({ ...l, centre: centreIsDoc ? 'diagram' : 'doc' }))}
            data-testid="docs-swap" aria-pressed={!centreIsDoc}
            title={centreIsDoc ? 'Put the diagram in the centre and the doc at the side' : 'Put the doc in the centre and the diagram at the side'}>
            <ArrowLeftRight size={13} /> {centreIsDoc ? 'Diagram to centre' : 'Doc to centre'}
          </button>
          {centreIsDoc ? diagram : doc}
        </div>
      </div>
    </PageShell>
  );
}

/** A vertical drag handle between two panels; arrow keys move it too (it is a focusable separator). */
function Handle({ label, testid, onMove }: { label: string; testid: string; onMove: (dx: number) => void }) {
  const last = useRef<number | null>(null);
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} title={label} tabIndex={0} data-testid={testid}
      className="group relative z-10 -mx-1 w-2 shrink-0 cursor-col-resize touch-none focus-visible:outline-none"
      onPointerDown={(e) => { last.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
      onPointerMove={(e) => { if (last.current === null) return; onMove(e.clientX - last.current); last.current = e.clientX; }}
      onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); onMove(e.key === 'ArrowLeft' ? -24 : 24); } }}>
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line transition-colors group-hover:w-[3px] group-hover:bg-[#5eead4]/60 group-focus-visible:w-[3px] group-focus-visible:bg-[#5eead4]" />
    </div>
  );
}

/** The doc: its markdown (the module's own doc comes from the module, SPEC §5.4). */
function DocPanel({ leaf, onOpen, graph }: { leaf?: DocsLeaf; onOpen: (to: NonNullable<GNode['open']>) => void; graph: boolean }) {
  const ix = useStore((s) => s.ix)!;
  const navigate = useStore((s) => s.navigate);
  if (!leaf) return <div className="grid flex-1 place-items-center text-sm text-mute" data-testid="docs-body">No docs yet.</div>;
  const m = ix.model.modules[leaf.module];
  return (
    <article className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-8" data-testid="docs-body" data-doc-path={leaf.path}>
      <div className="mx-auto max-w-[760px]">
        <div className="mb-3 flex flex-wrap items-center gap-2 pr-36 text-2xs text-dim">
          <OriginBadge o={moduleOrigin(ix, leaf.module)} />
          <span className="font-mono">{leaf.path}</span>
          {m && <button className="fx-btn" onClick={() => navigate({ module: m.id, facet: '' })} data-testid="docs-open-module">Open module <ChevronRight size={13} className="text-[#5eead4]" /></button>}
        </div>
        {graph && (
          <div className="float-right mb-2 ml-4 w-[280px] max-w-full rounded-lg border border-line bg-s1/60" data-testid="docs-related-box">
            <RelatedGraph modId={leaf.module} leaf={leaf} onOpen={onOpen} />
          </div>
        )}
        <div className="text-[13.5px]" data-pick={`doc:${leaf.path}`} data-pick-label={leaf.title}>
          <Md src={leaf.markdown ?? m?.readme ?? m?.description ?? ''} />
        </div>
      </div>
    </article>
  );
}

/** The diagram of the doc's module: its facets, on the same canvas as everywhere else. */
function DiagramPanel() {
  const { mod, facet } = useCurrent();
  const set = useStore((s) => s.set);
  return (
    <section className="flex min-h-0 flex-1 flex-col" data-testid="docs-diagram">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3 pr-40 text-sm">
        <span className="min-w-0 truncate text-fg/90">{mod?.title}</span>
        {mod && mod.facets.length > 1 && (
          <select value={facet?.id ?? ''} onChange={(e) => set({ facet: e.target.value, selected: null })} aria-label="Diagram"
            className="h-8 min-w-0 rounded-lg border border-line2 bg-s1 px-1.5 text-xs text-fg" data-testid="docs-facet">
            {mod.facets.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
          </select>
        )}
      </div>
      <div className="relative min-h-0 flex-1"><Canvas /></div>
    </section>
  );
}

// ------------------------------------------------------------------ the tree

type Naming = { key: string; mode: 'rename' | 'create'; tree: string; group: string } | null;

function DocsTree({ docs, current, onPick, canEdit }: { docs: DocsNode[]; current: string | null; onPick: (l: DocsLeaf) => void; canEdit: boolean }) {
  const ix = useStore((s) => s.ix)!;
  const say = useStore((s) => s.say);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(false);
  const [naming, setNaming] = useState<Naming>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set([...docs.filter((n) => n.kind === 'group').map((n) => groupKey(n as DocsGroup)), ...(current ? pathTo(docs, current) ?? [] : [])]));
  // the open doc is always visible
  useEffect(() => { if (current) setOpen((o) => new Set([...o, ...(pathTo(docs, current) ?? [])])); }, [current, docs]);
  const shown = useMemo(() => filterTree(docs, q), [docs, q]);
  const drag = useRef<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const run = async (ops: DocsTreeOp[]) => {
    let next: DocsNode[] | undefined;
    try {
      for (const op of ops) {
        const r = await postDocsTree(op);
        next = r.docs;
        if (op.op === 'create' && r.group) setOpen((o) => new Set([...o, `${op.tree}:${r.group}`])); // a new group opens, ready for docs
      }
    } catch (e) { say((e as Error).message, 'err'); }
    const m = useStore.getState().model;
    if (next && m) useStore.getState().setModel({ ...m, docs: next });
  };
  const drop = (into: Container, before?: DocsNode) => {
    const d = drag.current;
    drag.current = null;
    setOver(null);
    if (!d) return;
    const ops = dropOps(docs, d, into, before);
    if (typeof ops === 'string') say(ops, 'warn');
    else if (ops.length) {
      if (into.tree) setOpen((o) => new Set([...o, groupKey({ tree: into.tree, id: into.parent })])); // show where it landed
      void run(ops);
    }
  };
  const toggle = (k: string) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const searching = q.trim() !== '';

  const row = (n: DocsNode, depth: number, from: Container): ReactElement => {
    if (n.kind === 'doc') {
      const k = `doc:${from.tree}:${n.path}`;
      return (
        <div key={k} role="treeitem" aria-selected={n.path === current}
          draggable={edit} onDragStart={(e) => { drag.current = { kind: 'doc', path: n.path, from }; e.dataTransfer.setData('text/plain', n.path); }}
          onDragOver={(e) => { if (edit) { e.preventDefault(); setOver(k); } }} onDrop={(e) => { e.preventDefault(); drop(from, n); }}
          className={over === k ? 'fx-drop-before' : ''}>
          <button onClick={() => onPick(n)} data-doc={n.path} aria-current={n.path === current ? 'true' : undefined} title={n.path}
            className={`fx-row mb-px flex min-h-[36px] w-full items-center gap-2 pr-2 text-left text-sm md:min-h-[30px] ${n.path === current ? 'is-on' : 'text-mute hover:text-fg'} ${edit ? 'cursor-grab' : ''}`}
            style={{ paddingLeft: 10 + depth * 14 }}>
            <FileText size={13} className="shrink-0 text-dim" />
            <span className="truncate">{n.title}</span>
          </button>
        </div>
      );
    }
    const k = groupKey(n);
    const isOpen = searching || open.has(k);
    const editable = edit && n.tree !== null;
    const movable = editable && n.id !== '' && !(from.tree === 'workspace' && n.tree !== 'workspace');
    const repo = n.id === '' && n.tree ? ix.model.workspace.repos.find((r) => r.id === n.tree)?.module : undefined;
    return (
      <div key={k} role="treeitem" aria-expanded={isOpen} data-group={k}>
        <div draggable={movable} onDragStart={(e) => { drag.current = { kind: 'group', tree: n.tree!, id: n.id, from }; e.dataTransfer.setData('text/plain', k); }}
          onDragOver={(e) => { if (!edit) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setOver(e.clientY < r.top + r.height * 0.3 && movable ? `before:${k}` : `into:${k}`); }}
          onDrop={(e) => { e.preventDefault(); if (over === `before:${k}`) drop(from, n); else drop(inside(n)); }}
          className={`group/row flex items-center pr-1 ${over === `into:${k}` ? 'fx-drop-into' : over === `before:${k}` ? 'fx-drop-before' : ''}`}>
          {naming?.key === k && naming.mode === 'rename' ? (
            <div className="flex min-h-[36px] min-w-0 flex-1 items-center pr-2 md:min-h-[30px]" style={{ paddingLeft: 21 + depth * 14 }}>
              <NameInput initial={n.title} onDone={(t) => { setNaming(null); if (t && t !== n.title) void run([{ op: 'rename', tree: n.tree!, group: n.id, title: t }]); }} />
            </div>
          ) : (
            <button onClick={() => toggle(k)} data-testid="docs-group" data-group-key={k} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${n.title}`}
              className={`fx-row flex min-h-[36px] min-w-0 flex-1 items-center gap-1.5 pr-2 text-left text-sm md:min-h-[30px] ${n.tree === null ? 'text-dim' : 'text-fg/90'} ${movable ? 'cursor-grab' : ''}`}
              style={{ paddingLeft: 2 + depth * 14 }}>
              <ChevronRight size={13} className={`shrink-0 text-dim transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
              <span className={`truncate ${depth === 0 ? 'font-medium' : ''}`}>{n.title}</span>
              <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-1">
                {repo && <OriginBadge o={moduleOrigin(ix, repo)} />}
                <span className="text-2xs text-dim">{leaves(n.children).length}</span>
              </span>
            </button>
          )}
          {editable && (
            <span className="flex shrink-0 items-center">
              <IconButton label={`New group in ${n.title}`} onClick={() => { setNaming({ key: k, mode: 'create', tree: n.tree!, group: n.id }); setOpen((o) => new Set([...o, k])); }} data-testid="docs-group-add"><Plus size={13} /></IconButton>
              {n.id !== '' && <IconButton label={`Rename ${n.title}`} onClick={() => setNaming({ key: k, mode: 'rename', tree: n.tree!, group: n.id })} data-testid="docs-group-rename"><Pencil size={13} /></IconButton>}
              {n.id !== '' && <IconButton label={`Remove the group ${n.title} (its docs move up)`} onClick={() => void run([{ op: 'remove', tree: n.tree!, group: n.id }])} data-testid="docs-group-remove"><Trash2 size={13} /></IconButton>}
            </span>
          )}
        </div>
        {isOpen && (
          <div role="group">
            {naming?.key === k && naming.mode === 'create' && (
              <div style={{ paddingLeft: 24 + depth * 14 }} className="py-1 pr-2">
                <NameInput initial="" onDone={(t) => { setNaming(null); if (t) void run([{ op: 'create', tree: n.tree!, parent: n.id, title: t }]); }} />
              </div>
            )}
            {n.children.map((c) => row(c, depth + 1, inside(n)))}
            {!n.children.length && <div className="py-1 text-2xs text-dim" style={{ paddingLeft: 28 + depth * 14 }}>{edit ? 'Drop docs here' : 'Empty'}</div>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="docs-tree" data-edit={edit ? '1' : '0'}>
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line p-1.5">
        <label className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line2 bg-s1 px-2 text-sm md:h-8">
          <Search size={13} className="shrink-0 text-dim" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search docs" aria-label="Search docs" data-testid="docs-search"
            onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.preventDefault(); setQ(''); } }}
            className="min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-dim" />
        </label>
        {canEdit && (
          <button className={`fx-btn ${edit ? 'is-on' : ''}`} aria-pressed={edit} onClick={() => { setEdit(!edit); setNaming(null); }} data-testid="docs-arrange"
            title={edit ? 'Done arranging' : 'Arrange the tree: drag docs and groups, rename, add groups'}>{edit ? 'Done' : 'Arrange'}</button>
        )}
      </div>
      {edit && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-2 py-1.5 text-2xs text-dim">
          <span className="min-w-0 flex-1">Drag to move; drop on Unsorted to take a doc out.</span>
          <button className="fx-btn" onClick={() => setNaming({ key: 'top', mode: 'create', tree: 'workspace', group: '' })} data-testid="docs-new-group"><FolderPlus size={13} /> New group</button>
        </div>
      )}
      <div role="tree" aria-label="Docs" className="min-h-0 flex-1 overflow-y-auto p-1.5" data-testid="docs-list"
        onDragOver={(e) => { if (edit) e.preventDefault(); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(null); }}
        onDrop={(e) => { e.preventDefault(); if (drag.current) drop(WORKSPACE_TOP); }}>
        {naming?.key === 'top' && (
          <div className="px-2 py-1"><NameInput initial="" onDone={(t) => { setNaming(null); if (t) void run([{ op: 'create', tree: 'workspace', title: t, index: 0 }]); }} /></div>
        )}
        {shown.map((n) => row(n, 0, WORKSPACE_TOP))}
        {searching && !shown.length && <div className="p-3 text-sm text-mute">No doc matches “{q}”.</div>}
      </div>
    </div>
  );
}

/** A group title being typed: Enter keeps it, Escape or leaving the field drops it. */
function NameInput({ initial, onDone }: { initial: string; onDone: (title: string | null) => void }) {
  const [v, setV] = useState(initial);
  const done = useRef(false);
  const finish = (t: string | null) => { if (done.current) return; done.current = true; onDone(t?.trim() || null); };
  return (
    <input autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="Group title" aria-label="Group title" data-testid="docs-name"
      onClick={(e) => e.stopPropagation()} onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(v); }
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      }} onBlur={() => finish(v.trim() && v !== initial ? v : null)}
      className="h-7 w-full min-w-0 rounded-md border border-[#5eead4]/50 bg-s1 px-1.5 text-sm text-fg outline-none" />
  );
}
