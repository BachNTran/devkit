import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Boxes, Command, CornerDownLeft, FlaskConical, KanbanSquare, Package, Search, Tag } from 'lucide-react';
import { buildCommands } from '../lib/commands';
import { useStore } from '../store';
import { score } from '../lib/fuzzy';
import { findNodeFor } from '../lib/model';
import { layerColor, viewpointIcon, statusColor } from '../lib/theme';
import { Dot, Kbd, OriginBadge } from './bits';
import { moduleOrigin, type Origin } from '../lib/origin';
import type { LucideIcon } from 'lucide-react';

interface Item {
  key: string;
  type: 'command' | 'page' | 'release' | 'module' | 'facet' | 'requirement' | 'test' | 'work';
  keys?: string[];
  origin?: Origin;
  title: string;
  sub: string;
  hay: string;
  icon: LucideIcon;
  color?: string;
  go: () => void;
}

const TYPE_LABEL: Record<Item['type'], string> = { command: 'Actions', page: 'Pages and panels', release: 'Releases', module: 'Modules', facet: 'Facets', requirement: 'Requirements', test: 'Tests', work: 'Work items' };

export function Palette() {
  const open = useStore((s) => s.palette);
  const set = useStore((s) => s.set);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onClick={() => set({ palette: false })} />
          <motion.div
            key="pal"
            initial={{ opacity: 0, y: -8, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.985 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="fixed inset-x-0 top-[max(10px,8vh)] z-[61] mx-auto w-[min(620px,calc(100vw-20px))]"
            role="dialog"
            aria-label="Search"
          >
            <PaletteBody />
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function PaletteBody() {
  const ix = useStore((s) => s.ix)!;
  const set = useStore((s) => s.set);
  const navigate = useStore((s) => s.navigate);
  const focusNode = useStore((s) => s.focusNode);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 10);
    return () => clearTimeout(t);
  }, []);

  const all = useMemo<Item[]>(() => {
    const out: Item[] = [];
    // DIA-19: every page and every action, with its key (lib/commands)
    for (const c of buildCommands()) {
      if (c.id === 'search') continue;
      const type: Item['type'] = c.group === 'Releases' ? 'release' : c.group === 'Pages' || c.group === 'Panels' ? 'page' : 'command';
      out.push({ key: 'c:' + c.id, type, title: c.title, sub: c.hint ?? '', hay: `${c.title} ${c.group} ${c.hint ?? ''}`, icon: type === 'release' ? Package : type === 'page' ? ArrowRight : Command, keys: c.keys, go: c.run });
    }
    const goEntity = (module: string, facetIds: string[], id: string) => () => {
      const f = facetIds.map((fid) => ix.facet(module, fid)).find(Boolean);
      const n = findNodeFor(f, id);
      navigate({ module, facet: f?.id ?? '' }, { select: n?.id ?? null });
      if (n) setTimeout(() => focusNode(n.id), 420);
    };
    for (const m of Object.values(ix.model.modules)) {
      out.push({ key: 'm:' + m.id, type: 'module', title: m.title, sub: m.id, origin: moduleOrigin(ix, m.id), hay: `${m.title} ${m.id} ${m.kind} ${moduleOrigin(ix, m.id) === 'devkit' ? 'dev kit' : 'content'}`, icon: Boxes, color: layerColor(m.layer), go: () => navigate({ module: m.id, facet: '' }) });
      for (const f of m.facets) {
        out.push({ key: `f:${m.id}#${f.id}`, type: 'facet', title: f.title, sub: m.title, hay: `${f.title} ${f.viewpoint} ${m.title} ${m.id}`, icon: viewpointIcon(f.viewpoint), go: () => navigate({ module: m.id, facet: f.id }) });
      }
      for (const r of m.requirements ?? []) {
        out.push({ key: 'r:' + r.id, type: 'requirement', title: `${r.id}  ${r.title}`, sub: m.title, hay: `${r.id} ${r.title}`, icon: Tag, go: goEntity(m.id, ['requirements', 'tests'], r.id) });
      }
      for (const t of m.tests ?? []) {
        out.push({ key: 't:' + t.id, type: 'test', title: `${t.id}  ${t.title}`, sub: `${m.title} · ${t.env}`, hay: `${t.id} ${t.title} ${t.env}`, icon: FlaskConical, color: statusColor(t.result), go: goEntity(m.id, ['tests', 'requirements'], t.id) });
      }
    }
    const workFacet = ix.model.modules[ix.root]?.facets.find((f) => f.viewpoint === 'work' || f.id === 'work');
    for (const w of ix.model.work?.items ?? []) {
      out.push({ key: 'w:' + w.id, type: 'work', title: `${w.id}  ${w.title}`, sub: `${w.release ?? ''} · ${w.status}`, hay: `${w.id} ${w.title} ${w.owner ?? ''}`, icon: KanbanSquare, color: statusColor(w.status), go: goEntity(ix.root, workFacet ? [workFacet.id] : [], w.id) });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ix, navigate, focusNode]);

  const results = useMemo(() => {
    if (!q.trim()) {
      // a calm default: modules first, in tree order-ish
      return all.filter((x) => (x.type === 'command' && x.keys) || x.type === 'module' || x.type === 'work').slice(0, 50);
    }
    return all
      .map((x) => ({ x, raw: score(q, x.hay) }))
      .filter((r) => r.raw > 0)
      .map((r) => ({ x: r.x, s: r.raw + (r.x.type === 'module' ? 40 : r.x.type === 'facet' || r.x.type === 'command' || r.x.type === 'page' ? 0 : 10) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 50)
      .map((r) => r.x);
  }, [q, all]);

  useEffect(() => setI(0), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-idx="${i}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [i]);

  const run = (it?: Item) => {
    if (!it) return;
    set({ palette: false });
    it.go();
  };

  // group by type, keeping order of first appearance
  const groups: { type: Item['type']; items: { it: Item; idx: number }[] }[] = [];
  results.forEach((it, idx) => {
    let g = groups.find((x) => x.type === it.type);
    if (!g) groups.push((g = { type: it.type, items: [] }));
    g.items.push({ it, idx });
  });
  const flat = groups.flatMap((g) => g.items.map((x) => x.it));

  return (
    <div className="overflow-hidden rounded-2xl border border-line2 bg-s2 shadow-pop">
      <div className="flex h-12 items-center gap-2.5 border-b border-line px-3.5">
        <Search size={16} className="text-dim" />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(flat.length - 1, v + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(0, v - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); run(flat[i]); }
            else if (e.key === 'Escape') { e.preventDefault(); set({ palette: false }); }
          }}
          placeholder="Actions, pages, releases, modules, requirements, tests, work items…"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-dim md:text-base"
          data-testid="palette-input"
          aria-label="Search"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="hidden md:inline"><Kbd>esc</Kbd></span>
      </div>
      <div ref={list} className="max-h-[min(440px,62vh)] overflow-y-auto p-1.5" data-testid="palette-results">
        {flat.length === 0 && <div className="px-3 py-8 text-center text-sm text-mute">Nothing matches “{q}”.</div>}
        {groups.map((g) => (
          <div key={g.type} className="mb-1">
            <div className="px-2.5 pb-1 pt-2 text-2xs font-medium uppercase tracking-[0.08em] text-dim">{TYPE_LABEL[g.type]}</div>
            {g.items.map(({ it }) => {
              const idx = flat.indexOf(it);
              const active = idx === i;
              const I = it.icon;
              return (
                <button
                  key={it.key}
                  data-idx={idx}
                  onMouseMove={() => setI(idx)}
                  onClick={() => run(it)}
                  className={`flex h-11 w-full items-center gap-3 rounded-lg px-2.5 text-left md:h-10 ${active ? 'bg-white/[0.07]' : ''}`}
                >
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-line bg-white/[0.02]">
                    {it.type === 'module' ? <Dot c={it.color!} size={7} /> : <I size={13} style={it.color ? { color: it.color } : undefined} className={it.color ? '' : 'text-mute'} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-fg">{it.title}</span>
                  </span>
                  <OriginBadge o={it.origin} />
                  <span className="max-w-[40%] shrink-0 truncate text-xs text-dim">{it.sub}</span>
                  {it.keys && <span className="flex shrink-0 gap-0.5" data-keys={it.keys[0]}>{it.keys[0].split(' ').map((k, j) => <Kbd key={j}>{k}</Kbd>)}</span>}
                  {active && <CornerDownLeft size={13} className="hidden shrink-0 text-dim md:block" />}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
