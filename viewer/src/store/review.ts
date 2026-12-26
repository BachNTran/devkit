// Review: approvals of blocks and modules (only the owner, on the hub, with the passcode: WAY-5, WAY-23)
// and work-item thread replies.
import { approverStatus, hasApproverSession, LIVE, NeedPasscode, postApprove, postRevoke, postThreadReply } from '../lib/source';
import { approvalKey, type Slice } from './state';

export const reviewSlice: Slice<'approvals' | 'approver' | 'replies' | 'approve' | 'approveModule' | 'unapprove' | 'asApprover' | 'reply'> = (set, get) => ({
  approvals: {},
  approver: LIVE && hasApproverSession(),
  replies: {},

  asApprover: async (run, why) => {
    const ask = async () => {
      try {
        const st = await approverStatus();
        set({ dialog: { kind: 'passcode', setup: !st.passcode, then: run, why }, approver: false });
      } catch (e) {
        get().say(String((e as Error).message ?? e), 'err');
      }
    };
    if (!hasApproverSession()) return ask();
    try {
      await run();
    } catch (e) {
      if (e instanceof NeedPasscode) return ask(); // the token expired: ask again, then run
      get().say(String((e as Error).message ?? e), 'err');
    }
  },

  approve: async (module, facet, node) => {
    const key = approvalKey(module, facet, node.id);
    if (!LIVE) {
      set({ approvals: { ...get().approvals, [key]: node.hash } });
      get().say('Approved — preview, not saved');
      return;
    }
    await get().asApprover(async () => {
      await postApprove(module, `facet:${facet}#${node.id}`);
      set({ approvals: { ...get().approvals, [key]: node.hash } });
      get().say('Approved');
    });
  },

  unapprove: async (module, facet, node) => {
    const key = approvalKey(module, facet, node);
    if (LIVE) {
      return get().asApprover(async () => {
        await postRevoke(module, `facet:${facet}#${node}`);
        const a = { ...get().approvals };
        delete a[key];
        set({ approvals: a });
        get().say('Approval revoked');
      });
    }
    if (!get().approvals[key]) return;
    const a = { ...get().approvals };
    delete a[key];
    set({ approvals: a });
    get().say('Approval reverted');
  },

  approveModule: async (m) => {
    const key = `${m.id}|module`;
    if (!LIVE) {
      set({ approvals: { ...get().approvals, [key]: m.hash } });
      return get().say('Module approved — preview, not saved');
    }
    await get().asApprover(async () => {
      await postApprove(m.id, 'module');
      set({ approvals: { ...get().approvals, [key]: m.hash } });
      get().say('Module approved');
    });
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
