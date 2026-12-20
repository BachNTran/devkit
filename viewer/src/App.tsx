import { useEffect } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useStore, type HotState, useLive, useCurrent } from './store';
import { loadModel, subscribe } from './lib/source';
import { useIsPhone } from './lib/hooks';
import { TopBar } from './ui/TopBar';
import { FacetSwitcher, ModuleHeader } from './ui/FacetBar';
import { Canvas } from './canvas/Canvas';
import { DraftBar } from './ui/DraftBar';
import { Rail, Drawer } from './ui/Tree';
import { SidePanel, BottomSheet, Toast } from './ui/Panels';
import { Palette } from './ui/Palette';
import { ContextMenu, Dialogs } from './ui/Menu';
import { HubNote } from './ui/HubNote';
import { PrimaryBar, GlobalBar, ReleasesPage } from './ui/PrimaryBar';
import { DocsPage } from './ui/DocsPage';
import { SystemAside } from './ui/SystemAside';
import { AgentsPanel, useAgentFeed } from './ui/Agents';
import { ChatPanel, useChatFeed } from './ui/Chat';
import { AttentionPanel, useAttentionFeed } from './ui/Attention';
import { ProgressPanel } from './ui/Progress';
import { DevkitPage } from './ui/DevkitPage';
import { BacklogPage } from './ui/Backlog';
import { AnalysisPage } from './ui/Analysis';
import { CodeHost } from './ui/CodeView';
import { removeNode } from './lib/draft';
import { runKey } from './lib/commands';
import { noteExternal, startHistory } from './lib/history';
import { KeyHelp, HintBar } from './ui/Keys';
import { ContextBar } from './ui/ContextBar';

const readHash = () => {
  try {
    return decodeURIComponent(location.hash.replace(/^#/, ''));
  } catch {
    return '';
  }
};

export function App({ hot }: { hot: HotState }) {
  const live = useLive();
  const ix = useStore((s) => s.ix);
  const error = useStore((s) => s.error);
  const phone = useIsPhone();
  const page = useStore((s) => s.page);
  const viewpoint = useCurrent().facet?.viewpoint;
  useAgentFeed();
  useChatFeed();
  useAttentionFeed();

  // ---- boot: load model, then pick the initial view (hash > hot snapshot > default) ----
  useEffect(() => {
    let alive = true;
    const s = useStore.getState();
    loadModel()
      .then((m) => {
        if (!alive) return;
        s.setModel(m);
        const ix = useStore.getState().ix!;
        if (hot.approvals) useStore.setState({ approvals: hot.approvals });
        if (hot.replies) useStore.setState({ replies: hot.replies });
        const fromHash = ix.fromSlug(readHash());
        const fromHot = hot.module ? ix.resolveView(hot.module, hot.facet) : null;
        const v = fromHash ?? fromHot ?? ix.resolveView(ix.root)!;
        const sameAsHot = fromHot && v.module === fromHot.module && v.facet === fromHot.facet;
        const sel = sameAsHot && hot.selected && ix.facet(v.module, v.facet)?.nodes.some((n) => n.id === hot.selected) ? hot.selected : null;
        // replace, don't push, the first entry
        try {
          const h = ix.viewSlug(v.module, v.facet);
          if (readHash() !== h) history.replaceState(null, '', '#' + h);
        } catch {
          /* ignore */
        }
        useStore.getState().navigate(v, { fromHash: true, select: sel });
        startHistory();
      })
      .catch((e) => alive && s.setError(String(e?.message ?? e)));
    const unsub = subscribe(() => {
      loadModel().then((m) => useStore.getState().setModel(m)).catch(() => {});
    });
    return () => {
      alive = false;
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- hash routing ----
  useEffect(() => {
    if (!ix) return;
    const on = () => {
      const v = ix.fromSlug(readHash());
      const s = useStore.getState();
      if (v && (v.module !== s.module || v.facet !== s.facet)) {
        noteExternal();
        s.navigate(v, { fromHash: true });
      }
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [ix]);

  // ---- keyboard ----
  useEffect(() => {
    let gPending = false;
    const on = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (!s.ix) return;
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        s.set({ palette: !s.palette });
        return;
      }
      if (e.key === 'Escape') {
        gPending = false;
        if (e.defaultPrevented) return; // a dialog closed itself; one Esc, one step back

        if (s.keys) s.set({ keys: false });
        else if (s.dialog) s.set({ dialog: null });
        else if (s.tool !== 'select') s.set({ tool: 'select' });
        else if (s.menu) s.set({ menu: null });
        else if (s.panel) s.set({ panel: null });
        else if (s.page) {
          s.set({ page: null, drawer: false }); // the menu drawer belongs to the page it was opened over: both go, no scrim left behind
          (document.activeElement as HTMLElement | null)?.blur?.(); // the tab that opened it must not look selected
        }
        else if (s.palette) s.set({ palette: false });
        else if (s.diag) s.set({ diag: false });
        else if (s.drawer) s.set({ drawer: false });
        else if (s.info) s.set({ info: false });
        else if (s.selected) s.select(null);
        return;
      }
      if (typing || s.palette || s.dialog || s.keys) return;
      if (e.metaKey || e.ctrlKey || e.altKey) {
        if (!(e.altKey && e.key === 'ArrowUp')) return;
      }
      // DIA-19: g then a letter jumps to a page; single letters run the command bound to them (lib/commands)
      if (gPending) {
        gPending = false;
        if (runKey(`g ${e.key}`)) e.preventDefault();
        return;
      }
      if (e.key === 'g' && !s.menu) {
        gPending = true;
        setTimeout(() => { gPending = false; }, 1500);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        s.set({ keys: !s.keys });
        return;
      }
      const onButton = !!t && (t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'SELECT');
      if (!s.menu && (/^[ajkhlmnpucr.oiJK]$/.test(e.key) || (e.key === 'Enter' && !onButton))) {
        if (runKey(e.key)) { e.preventDefault(); return; }
      }
      // keyboard right-click: the menu of the selected block, else of the canvas
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        const el = s.selected ? document.querySelector(`.react-flow__node[data-id="${CSS.escape(s.selected)}"]`) : null;
        const cv = document.querySelector('[data-testid="canvas"]');
        const r = (el ?? cv)?.getBoundingClientRect();
        if (r) s.set({ menu: el ? { x: r.left + r.width / 2, y: r.top + r.height / 2, on: 'node', id: s.selected! } : { x: r.left + r.width / 2, y: r.top + r.height / 2, on: 'pane' } });
        return;
      }
      if (s.menu) return;
      if (e.key === 'Delete' && s.selected) {
        const f = s.ix.model.modules[s.module]?.facets.find((x) => x.id === s.facet);
        if (f && !f.derived) s.changeDraft(s.module, f, (d) => removeNode(f, d, s.selected!));
        else if (f) s.say('Derived facet — read-only. Sketch on an authored facet.', 'warn');
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        s.set({ palette: true });
      } else if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) {
        const m = s.ix.model.modules[s.module];
        if (m?.parent) {
          e.preventDefault();
          s.navigate({ module: m.parent, facet: '' });
        }
      } else if (e.key === '[' || e.key === ']') {
        const m = s.ix.model.modules[s.module];
        if (!m?.facets.length) return;
        const i = m.facets.findIndex((f) => f.id === s.facet);
        const n = (i + (e.key === ']' ? 1 : -1) + m.facets.length) % m.facets.length;
        s.navigate({ module: m.id, facet: m.facets[n].id });
      } else if (e.key === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        s.fit();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  if (error)
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <div>
          <div className="text-base font-medium">Could not load the model</div>
          <div className="mt-1 font-mono text-xs text-mute">{error}</div>
          {live && <div className="mt-2 text-xs text-dim">Is the engine serving /api/model?</div>}
        </div>
      </div>
    );
  if (!ix)
    return (
      <div className="grid h-full place-items-center">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/10 border-t-white/60" />
      </div>
    );

  return (
    <ReactFlowProvider>
      <div className="flex h-full flex-col" data-ready="1">
        {!phone && <GlobalBar />}
        <div className="flex min-h-0 flex-1">
        {!phone && <PrimaryBar />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          {/* WI-0061: one left panel — the Docs list and the system subject list replace the module tree there */}
          {!phone && page !== 'docs' && page !== 'backlog' && page !== 'analysis' && !(page === null && viewpoint === 'system') && <Rail />}
          <main className="flex min-w-0 flex-1 flex-col">
            {page === 'docs' ? <DocsPage /> : page === 'releases' ? <ReleasesPage /> : page === 'backlog' ? <BacklogPage /> : page === 'analysis' ? <AnalysisPage /> : (
              <>
                <FacetSwitcher />
                <ModuleHeader />
                <ContextBar />
                <DraftBar />
                <div className="flex min-h-0 flex-1">
                  {!phone && <SystemAside docked />}
                  <div className="relative min-h-0 min-w-0 flex-1">
                    <Canvas />
                    <HintBar />
                    {phone && <SystemAside />}
                  </div>
                </div>
              </>
            )}
          </main>
          {!phone && page !== 'docs' && page !== 'releases' && page !== 'backlog' && page !== 'analysis' && <SidePanel />}
        </div>
        </div>
        </div>
        {phone && <PrimaryBar />}
        {phone && <BottomSheet />}
        {phone && <Drawer />}
        <Palette />
        <KeyHelp />
        <ContextMenu />
        <Dialogs />
        <HubNote />
        <ProgressPanel />
        <AgentsPanel />
        <ChatPanel />
        <AttentionPanel />
        <DevkitPage />
        <CodeHost />
        <Toast />
      </div>
    </ReactFlowProvider>
  );
}
