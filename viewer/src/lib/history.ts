// WI-0065: every page, item, module and panel the owner opens is a browser history entry, so back and forward
// (browser, on-screen, Alt+Left) return to the previous context: the view, the selected block, the page, the open
// panel and the chat thread being answered. The URL hash stays the view slug (links and reloads keep working);
// the rest of the context rides in history.state.
import { useStore, type State } from '../store';

interface Ctx {
  module: string; facet: string; page: State['page']; selected: string | null; panel: State['panel'];
  release: string | null; chatAgent: string;
}
interface Entry extends Ctx { devkit: 'nav'; idx: number }

const ctxOf = (s: State): Ctx => ({
  module: s.module, facet: s.facet, page: s.page, selected: s.selected, panel: s.panel, release: s.release, chatAgent: s.chatAgent,
});
const key = (c: Ctx) => JSON.stringify(c);
/** a selection-only change this soon after the last entry replaces it (stepping with j/k is one entry) */
const COALESCE_MS = 700;

let started = false;
let restoring = false;
let external = false;
let last = '';
let lastAt = 0;
let idx = 0;

const hashOf = (c: Ctx) => {
  const ix = useStore.getState().ix;
  return ix ? '#' + ix.viewSlug(c.module, c.facet) : location.hash;
};

function write(c: Ctx, mode: 'push' | 'replace') {
  const e: Entry = { ...c, devkit: 'nav', idx };
  try {
    if (mode === 'push') history.pushState(e, '', hashOf(c));
    else history.replaceState(e, '', hashOf(c));
  } catch { /* sandboxed: no history */ }
}

/** The address bar changed by hand (or a test set location.hash): the browser made that entry already. */
export function noteExternal() { external = true; }

/** Start recording after the first view is on screen (App boot). */
export function startHistory() {
  if (started) return;
  started = true;
  const s = useStore.getState();
  const c = ctxOf(s);
  last = key(c);
  lastAt = Date.now();
  idx = 0;
  write(c, 'replace');
  useStore.setState({ histIdx: 0 });

  // one user action often changes several things (close the panel, then navigate, then select): record them
  // as one entry, after the action's synchronous updates are done
  let queued = false;
  useStore.subscribe(() => {
    if (restoring || queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; if (!restoring) record(); });
  });
  const record = () => {
    const st = useStore.getState();
    if (!st.ix) return;
    const c = ctxOf(st);
    const k = key(c);
    if (k === last) return;
    const prev = JSON.parse(last) as Ctx;
    const onlySelection = prev.module === c.module && prev.facet === c.facet && prev.page === c.page && prev.panel === c.panel
      && prev.release === c.release && prev.chatAgent === c.chatAgent;
    const now = Date.now();
    const replace = external || (onlySelection && !!prev.selected && !!c.selected && now - lastAt < COALESCE_MS);
    // record first: the histIdx update below re-enters this listener
    last = k;
    lastAt = now;
    external = false;
    if (replace) write(c, 'replace');
    else {
      idx += 1;
      write(c, 'push');
      useStore.setState({ histIdx: idx });
    }
  };

  window.addEventListener('popstate', (ev) => {
    const e = ev.state as Entry | null;
    if (!e || e.devkit !== 'nav') return; // a bare hash entry: the hashchange handler navigates
    restore(e);
  });
}

function restore(e: Entry) {
  const s = useStore.getState();
  const ix = s.ix;
  if (!ix) return;
  restoring = true;
  try {
    const v = ix.resolveView(e.module, e.facet) ?? { module: s.module, facet: s.facet };
    const sel = e.selected && ix.facet(v.module, v.facet)?.nodes.some((n) => n.id === e.selected) ? e.selected : null;
    useStore.setState({
      module: v.module, facet: v.facet, page: e.page, selected: sel, panel: e.panel, release: e.release, chatAgent: e.chatAgent || 'director',
      menu: null, dialog: null, palette: false, drawer: false, info: false, tool: 'select',
    });
    idx = e.idx;
    useStore.setState({ histIdx: idx });
    last = key(ctxOf(useStore.getState()));
    lastAt = Date.now();
  } finally {
    restoring = false;
  }
  if (e.selected) setTimeout(() => useStore.getState().focusNode(e.selected!), 420);
}

export function goBack() {
  if (useStore.getState().histIdx > 0) history.back();
}
