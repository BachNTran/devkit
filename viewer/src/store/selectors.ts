// Hooks and pure helpers over the store.
import type { FacetDraft, FacetView, Feedback, Model, ModuleView, NodeView, Review } from '../types';
import { useStore } from './index';
import { approvalKey, draftKey, type HotState } from './state';
import { normDraft } from '../lib/draft';

export function useCurrent(): { mod?: ModuleView; facet?: FacetView } {
  const ix = useStore((s) => s.ix);
  const module = useStore((s) => s.module);
  const facet = useStore((s) => s.facet);
  const mod = ix?.model.modules[module];
  return { mod, facet: mod?.facets.find((f) => f.id === facet) };
}

export function effectiveReview(approvals: Record<string, string>, module: string, facet: FacetView | undefined, node: NodeView): Review {
  if (!facet || facet.derived) return 'n/a';
  if (approvals[approvalKey(module, facet.id, node.id)] === node.hash) return 'approved';
  return node.review;
}

export function reviewQueue(approvals: Record<string, string>, module: string, facet: FacetView | undefined): NodeView[] {
  if (!facet || facet.derived) return [];
  return facet.nodes.filter((n) => {
    const r = effectiveReview(approvals, module, facet, n);
    return r === 'changed' || r === 'new';
  });
}

/** The facet's draft as the viewer sees it: local edits first, then what the engine read from disk. */
export function useDraft(module: string | undefined, facet: FacetView | undefined): FacetDraft | null {
  const local = useStore((s) => (module && facet ? s.drafts[draftKey(module, facet.id)] : undefined));
  if (!module || !facet) return null;
  // a derived facet carries sketch marks only (DIA-12)
  return local !== undefined ? local : normDraft(facet.draft);
}

/** All feedback: the model's, plus what this viewer added that the model does not have yet. */
export function allFeedback(model: Model | null | undefined, local: Feedback[]): Feedback[] {
  const base = model?.feedback ?? [];
  const ids = new Set(base.map((f) => f.id));
  return [...base, ...local.filter((f) => !ids.has(f.id))];
}
export function useFeedback(): Feedback[] {
  const model = useStore((s) => s.model);
  const local = useStore((s) => s.localFeedback);
  return allFeedback(model, local);
}

/** Feedback on one block, or (block undefined) on the module itself. */
export function feedbackOn(all: Feedback[], module: string, facet?: string, block?: string): Feedback[] {
  return all.filter((f) => f.module === module && (block ? f.block === block && (!f.facet || !facet || f.facet === facet) : !f.block));
}

export function snapshotState(): HotState {
  const s = useStore.getState();
  return { module: s.module, facet: s.facet, selected: s.selected, approvals: s.approvals, replies: s.replies };
}

/** The build mode, for components (finding 13 of the design review). */
export const useLive = () => useStore((s) => s.live);
