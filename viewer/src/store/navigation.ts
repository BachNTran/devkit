// Navigation and UI state: the model, the current view and selection, panels, toasts.
import { indexModel } from '../lib/model';
import { LIVE } from '../lib/source';
import type { Slice } from './state';
import { refreshDrafts } from './drafts';
import { refreshFeedback } from './feedback';

let toastId = 0;

export const navigationSlice: Slice<
  'model' | 'ix' | 'error' | 'module' | 'facet' | 'selected' | 'palette' | 'diag' | 'drawer' | 'rail' | 'info' | 'sheet' | 'fitNonce'
  | 'focus' | 'reviewIdx' | 'details' | 'keys' | 'release' | 'chatAgent' | 'histIdx' | 'legend' | 'nav' | 'toast' | 'menu' | 'hubNote' | 'tool' | 'panel' | 'agents' | 'chat' | 'attention' | 'live' | 'page' | 'dialog' | 'doc'
  | 'setModel' | 'setError' | 'navigate' | 'select' | 'set' | 'fit' | 'focusNode' | 'say'
> = (set, get) => ({
  model: null,
  ix: null,
  error: null,
  module: '',
  facet: '',
  selected: null,
  palette: false,
  diag: false,
  drawer: false,
  rail: true,
  info: false,
  sheet: 'mid',
  fitNonce: 0,
  focus: null,
  reviewIdx: 0,
  details: false,
  keys: false,
  release: null,
  chatAgent: 'director',
  histIdx: 0,
  legend: false,
  nav: false,
  toast: null,
  menu: null,
  hubNote: null,
  tool: 'select',
  panel: null,
  agents: null,
  chat: null,
  attention: null,
  live: LIVE,
  page: null,
  dialog: null,
  doc: null,

  setModel: (m) => {
    const ix = indexModel(m);
    const cur = get();
    if (LIVE) {
      // the engine is the truth again for every facet we are not still writing
      set({ localFeedback: refreshFeedback(m, cur.localFeedback), drafts: refreshDrafts(cur.drafts) });
    }
    // keep the current view if it still exists (live refresh)
    const keep = cur.module && ix.resolveView(cur.module, cur.facet);
    const v = keep || ix.resolveView(ix.root) || { module: ix.root, facet: '' };
    set({ model: m, ix, error: null, module: v.module, facet: v.facet });
  },
  setError: (e) => set({ error: e }),

  navigate: (v, opts) => {
    const { ix } = get();
    if (!ix) return;
    const r = ix.resolveView(v.module, v.facet) ?? v;
    const changed = r.module !== get().module || r.facet !== get().facet;
    set({
      module: r.module,
      facet: r.facet,
      selected: opts?.select !== undefined ? opts.select : changed ? null : get().selected,
      reviewIdx: 0,
      info: false,
      drawer: false,
      palette: false,
      page: null,
      tool: 'select',
    });
    // the URL and the history entry are written by lib/history (WI-0065)
    void opts?.fromHash;
  },

  select: (id) => set({ selected: id, sheet: id ? get().sheet : 'mid', info: false }),

  set: (p) => set(p),
  fit: () => set({ fitNonce: get().fitNonce + 1 }),
  focusNode: (id) => set({ focus: { node: id, nonce: (get().focus?.nonce ?? 0) + 1 } }),
  say: (text, tone = 'ok') => {
    const id = ++toastId;
    set({ toast: { id, text, tone } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 2600);
  },
});
