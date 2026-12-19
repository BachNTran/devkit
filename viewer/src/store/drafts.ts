// Drafts (SPEC §3.2, DIA-9, DIA-12): the viewer's sketch over a facet, never the facet itself.
// Static: local storage. Live: debounced PUT per facet; keys with a write in flight keep their overlay
// across model refreshes.
import type { FacetDraft } from '../types';
import { LIVE, deleteDraft, putDraft } from '../lib/source';
import { draftSize, emptyDraft, normDraft } from '../lib/draft';
import { DR_KEY, load, save } from './persist';
import { draftKey, type Slice } from './state';

const pending = new Map<string, ReturnType<typeof setTimeout>>();
const inflight = new Set<string>();
const filed = new Set<string>(); // work items already announced for a sketch

/** After a live refresh: the engine's draft wins for every facet we are not still writing. */
export function refreshDrafts(cur: Record<string, FacetDraft | null>): Record<string, FacetDraft | null> {
  const out: Record<string, FacetDraft | null> = {};
  for (const [k, v] of Object.entries(cur)) if (pending.has(k) || inflight.has(k)) out[k] = v;
  return out;
}

export const draftsSlice: Slice<'drafts' | 'changeDraft' | 'discardDraft'> = (set, get) => ({
  drafts: LIVE ? {} : load<Record<string, FacetDraft | null>>(DR_KEY, {}),

  changeDraft: (module, facet, fn, opts) => {
    if (facet.derived && !opts?.marks) {
      get().say('Derived facet — blocks are read-only here; sketch notes and shapes instead.', 'warn');
      return null;
    }
    const key = draftKey(module, facet.id);
    const cur = get().drafts[key] !== undefined ? get().drafts[key] : normDraft(facet.draft);
    const next = fn(cur ?? emptyDraft(facet.id));
    const value = draftSize(next) ? next : null;
    const drafts = { ...get().drafts, [key]: value };
    set({ drafts });
    if (!LIVE) {
      save(DR_KEY, drafts);
      return next;
    }
    clearTimeout(pending.get(key));
    pending.set(key, setTimeout(() => {
      pending.delete(key);
      inflight.add(key);
      const d = get().drafts[key];
      putDraft(module, facet.id, d ?? emptyDraft(facet.id))
        .then((r) => {
          if (r.item && !filed.has(r.item)) { filed.add(r.item); get().say(`Work item ${r.item} asks an agent to tidy this sketch`); }
        })
        .catch((e) => get().say(String((e as Error).message ?? e), 'err'))
        .finally(() => inflight.delete(key));
    }, 600));
    return next;
  },

  discardDraft: (module, facet) => {
    const key = draftKey(module, facet);
    clearTimeout(pending.get(key));
    pending.delete(key);
    const drafts = { ...get().drafts, [key]: null };
    set({ drafts });
    if (!LIVE) {
      save(DR_KEY, drafts);
      get().say('Draft discarded');
      return;
    }
    inflight.add(key);
    deleteDraft(module, facet)
      .then(() => get().say('Draft discarded'))
      .catch((e) => get().say(String((e as Error).message ?? e), 'err'))
      .finally(() => inflight.delete(key));
  },
});
