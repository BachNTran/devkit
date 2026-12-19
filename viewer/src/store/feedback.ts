// Feedback on blocks and modules (SPEC §2.5, WAY-9): posted live, kept in local storage in a static build.
import type { Feedback, Model } from '../types';
import { LIVE, postFeedback } from '../lib/source';
import { FB_KEY, load, save } from './persist';
import type { Slice } from './state';

function feedbackId(at: Date) {
  const hex = Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `FB-${at.toISOString().slice(0, 10).replace(/-/g, '')}-${hex}`;
}

/** After a live refresh: drop local items the engine now has. */
export function refreshFeedback(m: Model, local: Feedback[]): Feedback[] {
  const known = new Set((m.feedback ?? []).map((f) => f.id));
  return local.filter((f) => !known.has(f.id));
}

export const feedbackSlice: Slice<'localFeedback' | 'leaveFeedback'> = (set, get) => ({
  localFeedback: LIVE ? [] : load<Feedback[]>(FB_KEY, []),

  leaveFeedback: async (module, facet, block, text) => {
    const at = new Date();
    if (!LIVE) {
      const item: Feedback = { id: feedbackId(at), at: at.toISOString(), by: 'human', module, facet, block, text, status: 'open' };
      const next = [...get().localFeedback, item];
      set({ localFeedback: next });
      save(FB_KEY, next);
      get().say('Feedback saved in this browser — not in the repo');
      return;
    }
    try {
      const item = await postFeedback(module, facet, block, text);
      set({ localFeedback: [...get().localFeedback, { ...item, module }] });
      get().say('Feedback saved to the module');
    } catch (e) {
      get().say(String((e as Error).message ?? e), 'err');
      throw e;
    }
  },
});
