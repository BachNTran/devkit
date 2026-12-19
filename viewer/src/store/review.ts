// Review: approvals of blocks and modules (human only, WAY-5) and work-item thread replies.
import { LIVE, postApprove, postThreadReply } from '../lib/source';
import { approvalKey, type Slice } from './state';

export const reviewSlice: Slice<'approvals' | 'replies' | 'approve' | 'approveModule' | 'unapprove' | 'reply'> = (set, get) => ({
  approvals: {},
  replies: {},

  approve: async (module, facet, node) => {
    const key = approvalKey(module, facet, node.id);
    set({ approvals: { ...get().approvals, [key]: node.hash } });
    if (!LIVE) {
      get().say('Approved — preview, not saved');
      return;
    }
    try {
      await postApprove(module, `facet:${facet}#${node.id}`);
      get().say('Approved');
    } catch (e) {
      const a = { ...get().approvals };
      delete a[key];
      set({ approvals: a });
      get().say(String((e as Error).message ?? e), 'err');
    }
  },

  unapprove: async (module, facet, node) => {
    const key = approvalKey(module, facet, node);
    if (!get().approvals[key]) return;
    if (LIVE) {
      // the engine records approvals in the traveler and has no revoke route yet: say so, change nothing
      get().say('This approval is saved in the repo; reverting it needs the engine (not available yet)', 'warn');
      return;
    }
    const a = { ...get().approvals };
    delete a[key];
    set({ approvals: a });
    get().say('Approval reverted');
  },

  approveModule: async (m) => {
    const key = `${m.id}|module`;
    set({ approvals: { ...get().approvals, [key]: m.hash } });
    if (!LIVE) return get().say('Module approved — preview, not saved');
    try {
      await postApprove(m.id, 'module');
      get().say('Module approved');
    } catch (e) {
      const a = { ...get().approvals };
      delete a[key];
      set({ approvals: a });
      get().say(String((e as Error).message ?? e), 'err');
    }
  },

  reply: async (item, text) => {
    const entry = { at: new Date().toISOString(), text };
    if (!LIVE) {
      set({ replies: { ...get().replies, [item]: [...(get().replies[item] ?? []), entry] } });
      get().say('Reply added — preview, not saved');
      return;
    }
    try {
      await postThreadReply(item, text);
      get().say('Reply sent');
    } catch (e) {
      get().say(String((e as Error).message ?? e), 'err');
      throw e;
    }
  },
});
