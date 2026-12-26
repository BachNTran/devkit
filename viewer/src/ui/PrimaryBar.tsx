// DIA-15, DIA-17: the primary bar — tabs for the main pages (docs, system, work, releases, dev kit) as one
// designed group with a clear active tab, and a compact status cluster; repo links behind one button. Plus the Releases page it opens
// (the Docs page lives in DocsPage.tsx).
import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, BookOpen, Boxes, Eye, ChevronRight, FlaskConical, FolderGit2, KanbanSquare, Lock, Network, Package, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { useStore, useCurrent } from '../store';
import { statusColor, statusLabel, layerColor } from '../lib/theme';
import { relTime, useIsPhone } from '../lib/hooks';
import { Kbd, Mark, OriginBadge } from './bits';
import { itemOrigin, moduleOrigin, releaseOrigin } from '../lib/origin';
import { goItem } from '../lib/actions';
import { AgentsBadge } from './Agents';
import { ChatBadge } from './Chat';
import { AttentionBadge } from './Attention';
import { ChecksStatus } from './Checks';
import type { ModuleView } from '../types';

type Tab = 'docs' | 'system' | 'work' | 'releases' | 'devkit' | 'backlog' | 'analysis';
type PageTab = 'docs' | 'releases' | 'devkit' | 'backlog' | 'analysis';
const isPage = (t: string | null): t is PageTab => t === 'docs' || t === 'releases' || t === 'devkit' || t === 'backlog' || t === 'analysis';
const TABS: { id: Tab; label: string; icon: typeof BookOpen }[] = [
  { id: 'docs', label: 'Docs', icon: BookOpen },
  { id: 'system', label: 'System', icon: Network },
  { id: 'work', label: 'Work', icon: KanbanSquare },
  { id: 'releases', label: 'Releases', icon: Package },
  { id: 'devkit', label: 'Dev kit', icon: Boxes },
  { id: 'backlog', label: 'Review', icon: Eye },
  { id: 'analysis', label: 'Analysis', icon: BarChart3 },
];
/** The phone's bottom bar keeps five tabs; Review and Analysis are reached from search (`/`) there. */
const PHONE_TABS = TABS.filter((t) => t.id !== 'backlog' && t.id !== 'analysis');

/** The facet of the root module with this viewpoint, if the model has one. */
function rootFacet(ix: NonNullable<ReturnType<typeof useStore.getState>['ix']>, vp: string): string | undefined {
  return ix.model.modules[ix.root]?.facets.find((f) => f.viewpoint === vp || f.id === vp)?.id;
}

export function activeTab(page: string | null, viewpoint: string | undefined): Tab {
  if (isPage(page)) return page;
  return viewpoint === 'work' ? 'work' : 'system';
}

/** A status item. Clickable ones are raised buttons (DIA-16); information only is flat text. */
function Badge({ k, v, c, onClick, testid, icon: I }: { k: string; v: string; c: string; onClick?: () => void; testid?: string; icon?: typeof BookOpen }) {
  const body = (
    <>
      {I ? <I size={13} style={{ color: c }} aria-hidden /> : <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: c }} aria-hidden />}
      <span className="text-dim max-2xl:hidden">{k}</span>
      <span className="font-medium" style={{ color: c }}>{v}</span>
    </>
  );
  return onClick
    ? <button className="fx-btn" onClick={onClick} data-testid={testid} data-badge={k} title={`${k}: ${v}`}>{body}</button>
    : <span className="fx-flat px-1" data-testid={testid} data-badge={k} title={`${k}: ${v}`}>{body}</span>;
}

export function usePrimaryStats() {
  const m = useStore((s) => s.model)!;
  const ix = useStore((s) => s.ix)!;
  const root = m.modules[ix.root];
  const kit = m.workspace.devkit?.installed?.version ?? m.workspace.devkit?.engine?.version;
  const tests = useMemo(() => {
    let pass = 0, total = 0;
    for (const x of Object.values(m.modules)) for (const t of x.tests) { total++; if (t.result === 'pass') pass++; }
    return { pass, total };
  }, [m]);
  const open = m.work.items.filter((i) => i.status !== 'done').length;
  const repos = (root?.children ?? []).map((id) => m.modules[id]).filter(Boolean) as ModuleView[];
  const testColor = !tests.total ? '#8da295' : tests.pass === tests.total ? '#a3e635' : tests.pass / tests.total > 0.7 ? '#f2b450' : '#e0736b';
  return { kit, status: root?.status, tests, testColor, open, repos };
}

export function usePrimaryGo() {
  const ix = useStore((s) => s.ix)!;
  const set = useStore((s) => s.set);
  const navigate = useStore((s) => s.navigate);
  return (t: Tab) => {
    if (isPage(t)) return set({ page: t, menu: null, panel: null, drawer: false });
    const f = rootFacet(ix, t === 'system' ? 'system' : 'work');
    set({ drawer: false });
    navigate({ module: ix.root, facet: f ?? '' });
  };
}

/** DIA-15, DIA-17, WI-0059: desktop — the page rail on the left (NavRail) under a slim top bar (GlobalBar).
 *  Phone — a bottom tab bar; the status cluster and repo links sit in the menu drawer. */
export function PrimaryBar() {
  const page = useStore((s) => s.page);
  const { facet } = useCurrent();
  const phone = useIsPhone();
  const active = activeTab(page, facet?.viewpoint);
  const go = usePrimaryGo();

  if (phone)
    return (
      <nav aria-label="Pages" className="shrink-0 border-t border-line bg-[#0d1210] pb-[env(safe-area-inset-bottom)]" data-testid="primary-bar">
        <div role="tablist" className="grid h-[51px] grid-cols-5">
          {PHONE_TABS.map(({ id, label, icon: I }) => (
            <button key={id} role="tab" aria-selected={id === active} data-testid={`tab-${id}`} onClick={() => go(id)} className="fx-btab">
              <span className="fx-btab-ico relative"><I size={17} />{id === 'devkit' && <KitVersion compact />}</span>
              {label}
            </button>
          ))}
        </div>
      </nav>
    );

  return <NavRail active={active} go={go} />;
}

/** WI-0059: pages by group (DIA-18), content first; a new page joins a group, so the rail grows downwards. */
const GROUPS: { id: 'content' | 'hub' | 'devkit'; label: string; tabs: Tab[] }[] = [
  { id: 'content', label: 'Content', tabs: ['system', 'work', 'releases', 'docs'] },
  { id: 'hub', label: 'For you', tabs: ['backlog', 'analysis'] },
  { id: 'devkit', label: 'Dev kit', tabs: ['devkit'] },
];

/** WI-0059: the slim top bar — who and what (brand, the dev kit build), how things stand, who is talking. */
export function GlobalBar() {
  return (
    <div className="relative z-40 flex h-12 min-w-0 shrink-0 items-center gap-3 border-b border-line bg-[#0d1210] px-3" data-testid="top-bar">
      <Mark />
      <KitVersion />
      <div className="ml-auto flex min-w-0 items-center gap-1.5">
        <StatusCluster />
        <AttentionBadge />
        <AgentsBadge />
        <ChatBadge />
      </div>
    </div>
  );
}

/** WI-0059: the page rail, collapsible (icons with a caption, or icons beside labels), grouped content / dev kit. */
function NavRail({ active, go }: { active: Tab; go: (t: Tab) => void }) {
  const wide = useStore((s) => s.nav);
  const set = useStore((s) => s.set);
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const item = (id: Tab) => {
    const { label, icon: I } = TABS.find((t) => t.id === id)!;
    return (
      <button key={id} role="tab" aria-selected={id === active} data-testid={`tab-${id}`} onClick={() => go(id)} title={label}
        className={`fx-nav ${wide ? 'is-wide' : ''}`}>
        <I size={17} className="shrink-0" />
        <span className="fx-nav-label">{label}</span>
      </button>
    );
  };
  return (
    <nav aria-label="Pages" data-testid="primary-bar" data-wide={wide ? '1' : '0'}
      className={`flex shrink-0 flex-col border-r border-line bg-[#0d1210] py-2 transition-[width] duration-150 ${wide ? 'w-[180px] px-2' : 'w-[68px] px-1.5'}`}>
      <button data-testid="search" onClick={() => set({ palette: true })} title={`Search and commands (/ or ${mac ? '⌘' : 'Ctrl'}+K)`} aria-label="Search"
        className={`fx-nav mb-1 ${wide ? 'is-wide' : ''}`}>
        <Search size={17} className="shrink-0" />
        <span className="fx-nav-label">Search</span>
        {wide && <span className="ml-auto"><Kbd>/</Kbd></span>}
      </button>
      <div role="tablist" aria-orientation="vertical" className="no-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {GROUPS.map((g) => (
          <div key={g.id} className="flex flex-col gap-0.5" data-nav-group={g.id}>
            <div className={`fx-nav-group ${g.id === 'devkit' ? 'is-kit' : ''}`}>{g.label}</div>
            {g.tabs.map(item)}
            {g.id === 'content' && <ReposMenu wide={wide} />}
          </div>
        ))}
      </div>
      <button onClick={() => set({ nav: !wide })} data-testid="nav-toggle" aria-label={wide ? 'Collapse the page rail' : 'Expand the page rail'} title={wide ? 'Collapse' : 'Expand'}
        className={`fx-nav mt-1 ${wide ? 'is-wide' : ''}`}>
        {wide ? <PanelLeftClose size={16} className="shrink-0" /> : <PanelLeftOpen size={16} className="shrink-0" />}
        <span className="fx-nav-label">{wide ? 'Collapse' : 'Expand'}</span>
      </button>
    </nav>
  );
}

/** The status cluster: dev kit and tests are information (flat); status, open items, agents and chat open something (raised). */
export function StatusCluster({ wrap = false }: { wrap?: boolean }) {
  const { status, tests, testColor, open } = usePrimaryStats();
  const go = usePrimaryGo();
  return (
    <div className={`flex items-center gap-1.5 ${wrap ? 'flex-wrap' : 'shrink-0'}`} data-testid="badges">
      <Badge k="tests" v={`${tests.pass}/${tests.total}`} c={testColor} testid="badge-tests" icon={FlaskConical} />
      {!wrap && <span className="mx-0.5 h-5 w-px bg-line2" aria-hidden />}
      <Badge k="status" v={statusLabel(status ?? 'none')} c={statusColor(status)} onClick={() => go('system')} testid="badge-status" />
      <Badge k="open items" v={String(open)} c={open ? '#f2b450' : '#a3e635'} onClick={() => go('work')} testid="badge-open" icon={KanbanSquare} />
      {wrap && <AgentsBadge />}
      {wrap && <ChatBadge />}
    </div>
  );
}

/** The dev kit build being looked at, beside the brand (always visible): the workspace's dev kit version;
 *  the engine's too when it runs from a different one. Opens the Dev kit page. */
export function KitVersion({ compact = false }: { compact?: boolean }) {
  const kit = useStore((s) => s.model?.workspace.devkit);
  const set = useStore((s) => s.set);
  const v = kit?.installed?.version ?? kit?.engine?.version;
  const eng = kit?.engine?.version;
  const differs = !!kit?.installed && !!eng && eng !== kit.installed.version;
  const c = differs ? '#f2b450' : '#5eead4';
  // phone: a flat caption on the Dev kit tab of the bottom bar (the tab is what you tap)
  if (compact)
    return <span className="pointer-events-none absolute -right-2.5 -top-1.5 rounded-md bg-[#0d1210] px-1 font-mono text-[9.5px] leading-[13px]" style={{ color: c, border: `1px solid ${c}55` }} data-testid="kit-version">{v ?? '—'}</span>;
  return (
    <button onClick={() => set({ page: 'devkit', menu: null, panel: null, drawer: false })} data-testid="badge-devkit" data-badge="dev kit"
      title={`Dev kit ${v ?? 'unknown'}${differs ? ` · engine runs ${eng}` : ''} — open the Dev kit page`}
      className="fx-btn !h-7 !gap-1.5 !px-2 font-mono !text-[11px]" style={{ color: c, borderColor: `${c}55` }}>
      <Boxes size={12} aria-hidden />
      <span className="font-sans text-dim max-2xl:hidden">dev kit</span>
      {v ?? '—'}{differs ? <span className="font-sans">· engine {eng}</span> : null}
      <ChevronRight size={12} className="text-dim" aria-hidden />
    </button>
  );
}

/** Get started and every repo, behind one button (desktop) or in the drawer (phone). */
function ReposMenu({ wide }: { wide: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button className={`fx-nav ${wide ? 'is-wide' : ''} ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} data-testid="repos-menu" title="Repos and get started">
        <FolderGit2 size={17} className="shrink-0" />
        <span className="fx-nav-label">Repos</span>
        {wide && <ChevronRight size={13} className="ml-auto text-dim" />}
      </button>
      {open && (
        <div className="absolute left-full top-0 z-50 ml-2 w-[300px] rounded-xl border border-line bg-s2 p-1.5 shadow-pop" onClick={() => setOpen(false)}>
          <QuickLinks />
        </div>
      )}
    </div>
  );
}

export function QuickLinks() {
  const set = useStore((s) => s.set);
  const { repos } = usePrimaryStats();
  const repoViews = useStore((s) => s.model?.workspace.repos);
  // a repo's version is on its RepoView (SPEC §5), keyed by the repo's root module
  const versionOf = (moduleId: string) => repoViews?.find((r) => r.module === moduleId)?.version;
  const navigate = useStore((s) => s.navigate);
  return (
    <div className="grid gap-1" data-testid="quick-links">
      <button className="fx-row flex min-h-[40px] items-center gap-2 px-2.5 text-left text-sm text-[#5eead4]" onClick={() => set({ page: 'docs', drawer: false })} data-link="start">
        <BookOpen size={14} /> Get started <ChevronRight size={14} className="fx-chev" />
      </button>
      {repos.map((r) => (
        <button key={r.id} className="fx-row flex min-h-[40px] items-center gap-2 px-2.5 text-left text-sm text-fg/90" onClick={() => { set({ drawer: false }); navigate({ module: r.id, facet: '' }); }} data-link={r.id}>
          <span className="h-4 w-[3px] shrink-0 rounded-full" style={{ background: layerColor(r.layer) }} />
          <span className="min-w-0 truncate">{r.title}</span>
          {versionOf(r.id) ? <span className="shrink-0 font-mono text-2xs text-dim">{versionOf(r.id)}</span> : null}
          <ChevronRight size={14} className="fx-chev" />
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ pages

export function PageShell({ title, sub, children, testid }: { title: string; sub?: string; children: React.ReactNode; testid: string }) {
  const set = useStore((s) => s.set);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid={testid}>
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-4">
        <h1 className="text-[15px] font-semibold tracking-tight text-fg">{title}</h1>
        {sub && <span className="min-w-0 truncate text-sm text-mute">{sub}</span>}
        <button aria-label="Back to the canvas" title="Back to the canvas (Esc)" onClick={() => set({ page: null })} className="ml-auto grid h-10 w-10 place-items-center rounded-lg text-mute hover:bg-white/[0.06] hover:text-fg md:h-8 md:w-8"><X size={16} /></button>
      </div>
      {children}
    </div>
  );
}

/** WRK-18: versioned releases (R-x.y.z) by version, numbered ones (REL-n) by sequence; newest first, versions above numbers. */
const relKey = (id: string): [number, number[]] => {
  const v = /^R-(\d+)\.(\d+)\.(\d+)/.exec(id);
  if (v) return [1, [+v[1], +v[2], +v[3]]];
  const n = /^REL-(\d+)/.exec(id);
  return [0, [n ? +n[1] : 0]];
};
export const relCompare = (a: string, b: string) => {
  const [ka, va] = relKey(a), [kb, vb] = relKey(b);
  if (ka !== kb) return kb - ka;
  for (let i = 0; i < Math.max(va.length, vb.length); i++) if ((va[i] ?? 0) !== (vb[i] ?? 0)) return (vb[i] ?? 0) - (va[i] ?? 0);
  return 0;
};
/** The release's status in plain words: planning, locked (scope fixed, work going on) or shipped. */
const relWord = (s: string) => (s === 'planning' ? 'planning' : s === 'released' ? 'shipped' : 'locked');

export function ReleasesPage() {
  const ix = useStore((s) => s.ix)!;
  const all = ix.model.work.releases;
  const repoName = (id?: string | null) => {
    const mod = id ? ix.model.workspace.repos.find((x) => x.id === id)?.module : undefined;
    return (mod && ix.model.modules[mod]?.title) || id || 'Workspace';
  };
  const groups = useMemo(() => {
    const g = new Map<string, typeof all>();
    for (const r of all) g.set(r.repo ?? '', [...(g.get(r.repo ?? '') ?? []), r]);
    return [...g.entries()].map(([repo, rs]) => ({ repo, rs: [...rs].sort((a, b) => relCompare(a.id, b.id)) }));
  }, [all]);
  // DIA-20, WRK-18: one release open at a time; the one in progress first
  const pick = useStore((s) => s.release);
  const setPick = (id: string) => useStore.getState().set({ release: id });
  const shown = all.find((r) => r.id === pick) ?? all.find((r) => r.status === 'in_progress') ?? groups[0]?.rs[0];
  const order = ['done', 'review', 'in_progress', 'blocked', 'planned'];
  return (
    <PageShell title="Releases" sub={`${all.length} releases in ${groups.length} project${groups.length === 1 ? '' : 's'} · scope locked before work starts`} testid="releases-page">
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5" data-testid="release-tabs">
        <div className="mx-auto grid max-w-[900px] grid-cols-[minmax(0,1fr)] gap-5">
          <ChecksStatus />
          {groups.map(({ repo, rs }) => {
            const rm = ix.model.workspace.repos.find((x) => x.id === repo)?.module;
            return (
              <div key={repo} data-testid="release-group" data-repo={repo}>
                <div className="mb-1.5 flex items-center gap-2 px-1">
                  <span className="text-sm font-semibold text-fg">{repoName(repo)}</span>
                  <OriginBadge o={rm ? moduleOrigin(ix, rm) : releaseOrigin(ix, rs[0])} />
                </div>
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
                  {rs.map((r) => {
                    const items = (r.items ?? []).map((id) => ix.workItem(id)).filter(Boolean);
                    const done = items.filter((i) => i!.status === 'done').length;
                    const open = r.id === shown?.id;
                    return (
                      <li key={r.id}>
                        <button role="tab" aria-selected={open} aria-expanded={open} onClick={() => setPick(r.id)} data-testid="release-tab" data-release={r.id} data-word={relWord(r.status)}
                          className={`fx-click min-h-[44px] !items-start px-3 py-2 text-left ${open ? 'is-on' : ''}`}>
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: statusColor(r.status) }} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2">
                              <span className="font-mono text-xs text-mute">{r.id}</span>
                              <span className="text-sm font-medium text-fg">{r.title}</span>
                            </span>
                            <span className="block truncate text-2xs text-dim" data-testid="release-goal">{r.goal ?? 'no goal written'}</span>
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-0.5 text-2xs text-dim">
                            <span className="fx-status-chip" style={{ ['--sc' as string]: statusColor(r.status) }}>{relWord(r.status)}</span>
                            <span>{done}/{items.length} done{r.status !== 'planning' && <Lock size={10} className="ml-1 inline" aria-label="scope locked" />}{r.locked_at ? ` ${relTime(r.locked_at)}` : ''}</span>
                          </span>
                          <ChevronRight size={14} className={`fx-chev mt-1 ${open ? 'rotate-90' : ''}`} />
                        </button>
                        {open && (
                          <section className="ml-3 mt-1.5 border-l border-line pl-3" data-testid="release" data-release={r.id}>
                            <div className="flex h-1.5 overflow-hidden rounded-full bg-white/[0.06]" title={`${done}/${items.length} done`} data-testid="release-bar">
                              {order.map((st) => {
                                const n = items.filter((i) => i!.status === st).length;
                                return n ? <span key={st} style={{ width: `${(100 * n) / Math.max(1, items.length)}%`, background: statusColor(st) }} /> : null;
                              })}
                            </div>
                            <ul className="mt-2 grid gap-1.5 md:grid-cols-2">
                              {items.map((i) => (
                                <li key={i!.id}>
                                  <button onClick={() => goItem(i!.id)} className="fx-click min-h-[44px] px-3 py-1.5 text-sm" data-testid="release-item">
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor(i!.status) }} title={statusLabel(i!.status)} />
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-fg/90">{i!.title}</span>
                                      <span className="block truncate text-2xs text-dim"><span className="font-mono">{i!.id}</span> · {statusLabel(i!.status)}{i!.topic ? ` · ${i!.topic}` : ''}</span>
                                    </span>
                                    <OriginBadge o={itemOrigin(ix, i!)} />
                                    <ChevronRight size={14} className="fx-chev" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </PageShell>
  );
}
