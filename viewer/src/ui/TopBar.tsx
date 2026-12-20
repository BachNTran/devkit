import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, ChevronRight, PanelLeft, CircleAlert, Info, Menu, Search, X, MessageSquare } from 'lucide-react';
import { goBack } from '../lib/history';
import { useStore, useFeedback, useLive } from '../store';
import type { Feedback } from '../types';
import { useIsPhone, relTime } from '../lib/hooks';
import { layerColor } from '../lib/theme';
import { IconButton } from './bits';
import { HubNoteButton } from './HubNote';
import { ProgressButton } from './Progress';
import { Away } from './Away';
import { AttentionBadge } from './Attention';

function Breadcrumb() {
  const ix = useStore((s) => s.ix)!;
  const module = useStore((s) => s.module);
  const navigate = useStore((s) => s.navigate);
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  const path = ix.path(module);
  useEffect(() => setOpen(false), [module]);

  const crumb = (m: (typeof path)[number], i: number) => {
    const last = i === path.length - 1;
    return (
      <button
        key={m.id}
        data-testid={`crumb-${m.id}`}
        data-pick={`module:${m.id}`}
        data-pick-label={m.title}
        onClick={() => !last && navigate({ module: m.id, facet: '' })}
        className={`flex h-10 min-w-[40px] max-w-full items-center gap-1.5 rounded-md px-1.5 text-sm md:h-8 md:min-w-0 transition-colors ${last ? 'font-medium text-fg' : 'text-mute hover:bg-white/[0.05] hover:text-fg'}`}
        title={m.id}
      >
        {m.layer !== 'workspace' && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: layerColor(m.layer) }} />}
        <span className="truncate">{i === 0 ? ix.model.workspace.name || m.title : m.title}</span>
      </button>
    );
  };
  const sep = (k: string) => <ChevronRight key={k} size={13} className="shrink-0 text-dim/70" />;

  const collapse = phone && path.length > 2;
  const items: React.ReactNode[] = [];
  if (collapse) {
    items.push(
      <button key="more" onClick={() => setOpen((o) => !o)} aria-label="Show full path" data-testid="crumb-more" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-mute hover:bg-white/[0.05]">
        …
      </button>,
    );
    path.slice(-2).forEach((m, j) => {
      items.push(sep('s' + j));
      items.push(<div key={'c' + j} className={`min-w-0 overflow-hidden ${j === 0 ? 'min-w-[72px] max-w-[38%] shrink-[2]' : 'shrink'}`}>{crumb(m, path.length - 2 + j)}</div>);
    });
  } else {
    path.forEach((m, i) => {
      if (i) items.push(sep('s' + i));
      items.push(<div key={'c' + i} className="min-w-0 shrink overflow-hidden">{crumb(m, i)}</div>);
    });
  }
  return (
    <div className="relative min-w-0 flex-1">
      <nav className="flex min-w-0 items-center overflow-hidden" aria-label="Module path">
        {items}
      </nav>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}
            className="absolute left-0 top-10 z-50 w-[min(320px,calc(100vw-24px))] rounded-xl border border-line bg-s2 p-1.5 shadow-pop"
          >
            {path.map((m, i) => (
              <button key={m.id} onClick={() => { setOpen(false); navigate({ module: m.id, facet: '' }); }}
                className="flex h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-sm text-fg/90 hover:bg-white/[0.05]" style={{ paddingLeft: 8 + i * 12 }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: layerColor(m.layer) }} />
                <span className="truncate">{m.title}</span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** One place for "what changed": every module with files changed since its last approval. No need to remember the blocks. */
function Changes() {
  const ix = useStore((s) => s.ix)!;
  const navigate = useStore((s) => s.navigate);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const mods = Object.values(ix.model.modules);
  const changed = mods.filter((m) => (m.sinceApproval?.changed.length ?? 0) > 0);
  const never = mods.filter((m) => !m.sinceApproval).length;
  const files = changed.reduce((n, m) => n + m.sinceApproval!.changed.length, 0);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} data-testid="changes"
        className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-xs text-mute transition-colors hover:bg-white/[0.06] md:h-8">
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: changed.length ? '#f2b450' : '#34403a' }} />
        <span className="max-xl:hidden">Changes</span> <span className={changed.length ? 'text-[#f2b450]' : 'text-dim'}>{changed.length}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.15 }}
            className="absolute right-0 top-11 z-50 w-[min(400px,calc(100vw-20px))] overflow-hidden rounded-xl border border-line bg-s2 shadow-pop" data-testid="changes-panel"
          >
            <div className="flex items-center border-b border-line px-3 py-2.5">
              <span className="text-sm font-medium">Changed since approval</span>
              <span className="ml-2 text-xs text-dim">{changed.length} module{changed.length === 1 ? '' : 's'} · {files} file{files === 1 ? '' : 's'}</span>
              <IconButton label="Close" className="ml-auto -mr-1" onClick={() => setOpen(false)}><X size={14} /></IconButton>
            </div>
            <div className="max-h-[60vh] overflow-auto p-1.5">
              {changed.length === 0 && <div className="px-3 py-6 text-center text-sm text-mute">Nothing changed in what you approved.</div>}
              {changed.map((m) => (
                <button key={m.id} onClick={() => { setOpen(false); navigate({ module: m.id, facet: '' }); }}
                  className="flex w-full items-start gap-2.5 fx-row px-2.5 py-2 text-left ">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#f2b450]" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-fg/90">{m.title}</span>
                    <span className="mt-0.5 block truncate font-mono text-2xs text-dim">{m.sinceApproval!.changed.map((c) => c.path).join(' · ')}</span>
                  </span>
                  <span className="shrink-0 text-2xs text-dim">{m.sinceApproval!.changed.length}</span>
                </button>
              ))}
            </div>
            {never > 0 && <div className="border-t border-line px-3 py-2 text-2xs text-dim">{never} module{never === 1 ? '' : 's'} never approved — not tracked until you approve them.</div>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Every feedback item in the workspace, open first; each jumps to its block (WAY-9). */
function FeedbackPanel() {
  const live = useLive();
  const ix = useStore((s) => s.ix)!;
  const navigate = useStore((s) => s.navigate);
  const focusNode = useStore((s) => s.focusNode);
  const all = useFeedback();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const items = [...all].sort((a, b) => (a.status === b.status ? b.at.localeCompare(a.at) : a.status === 'open' ? -1 : 1));
  const nOpen = all.filter((f) => f.status === 'open').length;
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [open]);
  const go = (f: Feedback) => {
    setOpen(false);
    const s = useStore.getState();
    const same = s.module === f.module && (!f.facet || s.facet === f.facet);
    navigate({ module: f.module, facet: f.facet ?? '' }, { select: f.block ?? null });
    if (f.block) setTimeout(() => focusNode(f.block!), same ? 0 : 420);
  };
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} data-testid="feedback"
        className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-xs text-mute transition-colors hover:bg-white/[0.06] md:h-8">
        <MessageSquare size={13} className={nOpen ? 'text-[#5eead4]' : 'text-dim'} />
        <span className="max-xl:hidden">Feedback</span> <span className={nOpen ? 'text-[#5eead4]' : 'text-dim'}>{nOpen}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.15 }}
            className="absolute right-0 top-11 z-50 w-[min(440px,calc(100vw-20px))] overflow-hidden rounded-xl border border-line bg-s2 shadow-pop" data-testid="feedback-panel"
          >
            <div className="flex items-center border-b border-line px-3 py-2.5">
              <span className="text-sm font-medium">Feedback</span>
              <span className="ml-2 text-xs text-dim">{nOpen} open · {all.length - nOpen} resolved</span>
              <IconButton label="Close" className="ml-auto -mr-1" onClick={() => setOpen(false)}><X size={14} /></IconButton>
            </div>
            <div className="max-h-[60vh] overflow-auto p-1.5">
              {items.length === 0 && <div className="px-3 py-6 text-center text-sm text-mute">No feedback yet. Right-click a block to leave some.</div>}
              {items.map((f) => (
                <button key={f.id} onClick={() => go(f)} data-status={f.status} className="flex w-full items-start gap-2.5 fx-row px-2.5 py-2 text-left ">
                  <MessageSquare size={13} className={`mt-0.5 shrink-0 ${f.status === 'open' ? 'text-[#5eead4]' : 'text-dim'}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block whitespace-pre-wrap text-sm [overflow-wrap:anywhere] ${f.status === 'open' ? 'text-fg/90' : 'text-mute line-through decoration-white/20'}`}>{f.text}</span>
                    <span className="mt-0.5 block truncate text-2xs text-dim">
                      {f.status} · {ix.model.modules[f.module]?.title ?? f.module}{f.block ? ` · ${f.facet ? `${f.facet}#` : ''}${f.block}` : ''} · {relTime(f.at)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            <div className="border-t border-line px-3 py-2 text-2xs text-dim">
              {live ? "Saved in each module's feedback.yaml; agents resolve it through the engine." : 'Static build: new feedback stays in this browser only.'}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Diagnostics() {
  const ix = useStore((s) => s.ix)!;
  const open = useStore((s) => s.diag);
  const set = useStore((s) => s.set);
  const navigate = useStore((s) => s.navigate);
  const ref = useRef<HTMLDivElement>(null);
  const diags = ix.model.diagnostics ?? [];
  const errs = diags.filter((d) => d.level === 'error').length;
  const warns = diags.filter((d) => d.level === 'warn').length;
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) set({ diag: false });
    };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [open, set]);
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => set({ diag: !open })}
        data-testid="diag"
        aria-label={`Diagnostics: ${errs} errors, ${warns} warnings`}
        className="flex h-10 items-center gap-2 rounded-lg px-2 text-xs text-mute transition-colors hover:bg-white/[0.06] md:h-8"
      >
        <span className="flex items-center gap-1"><CircleAlert size={13} className={errs ? 'text-[#e0736b]' : 'text-dim'} />{errs}</span>
        <span className="flex items-center gap-1"><AlertTriangle size={13} className={warns ? 'text-[#e39a4f]' : 'text-dim'} />{warns}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.15 }}
            className="absolute right-0 top-11 z-50 w-[min(380px,calc(100vw-20px))] overflow-hidden rounded-xl border border-line bg-s2 shadow-pop"
          >
            <div className="flex items-center border-b border-line px-3 py-2.5">
              <span className="text-sm font-medium">Diagnostics</span>
              <span className="ml-2 text-xs text-dim">{diags.length}</span>
              <IconButton label="Close" className="ml-auto -mr-1" onClick={() => set({ diag: false })}><X size={14} /></IconButton>
            </div>
            <div className="max-h-[60vh] overflow-auto p-1.5">
              {diags.length === 0 && <div className="px-3 py-6 text-center text-sm text-mute">No diagnostics.</div>}
              {diags.map((d, i) => {
                const I = d.level === 'error' ? CircleAlert : d.level === 'warn' ? AlertTriangle : Info;
                const c = d.level === 'error' ? '#e0736b' : d.level === 'warn' ? '#e39a4f' : '#8da295';
                const can = d.module && ix.model.modules[d.module];
                return (
                  <button key={i} disabled={!can}
                    onClick={() => { if (can) { set({ diag: false }); navigate({ module: d.module!, facet: '' }); } }}
                    className="flex w-full items-start gap-2.5 fx-row px-2.5 py-2 text-left disabled:pointer-events-none">
                    <I size={14} color={c} className="mt-0.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-sm text-fg/90">{d.message}</span>
                      <span className="mt-0.5 block font-mono text-2xs text-dim">{d.code}{d.module ? ` · ${d.module}` : ''}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The context bar: where you are (breadcrumb) and the review tools as one raised group (DIA-16).
 *  Phone: menu, breadcrumb, search and diagnostics only; the page tabs are the bottom bar. */
export function TopBar() {
  const live = useLive();
  const set = useStore((s) => s.set);
  const phone = useIsPhone();
  const histIdx = useStore((s) => s.histIdx);
  const rail = useStore((s) => s.rail);
  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center gap-1 border-b border-line bg-bg/95 px-2 backdrop-blur md:h-11 md:gap-2 md:px-3">
      {phone ? <IconButton label="Modules" data-testid="menu" onClick={() => set({ drawer: true })}><Menu size={17} /></IconButton>
        : <IconButton label={rail ? 'Hide module tree' : 'Show module tree'} onClick={() => set({ rail: !rail })}><PanelLeft size={16} /></IconButton>}
      {(!phone || histIdx > 0) && (
        <IconButton label="Back (Alt+←)" data-testid="back" disabled={histIdx === 0} onClick={goBack} className="disabled:pointer-events-none disabled:opacity-30">
          <ArrowLeft size={phone ? 17 : 16} />
        </IconButton>
      )}
      <Breadcrumb />
      {live && !phone && <span className="mr-1 inline-flex items-center gap-1.5 text-2xs text-mute"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#a3e635]" />live</span>}
      {phone ? (
        <>
          <AttentionBadge compact />
          <IconButton label="Search" data-testid="search" onClick={() => set({ palette: true })}><Search size={17} /></IconButton>
          <Diagnostics />
        </>
      ) : (
        <div className="fx-tools" aria-label="Review tools" role="group">
          <Away />
          <ProgressButton />
          <HubNoteButton />
          <FeedbackPanel />
          <Changes />
          <Diagnostics />
        </div>
      )}
    </header>
  );
}
