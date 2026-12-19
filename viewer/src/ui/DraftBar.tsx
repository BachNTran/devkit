import { PenLine } from 'lucide-react';
import { useStore, useCurrent, useDraft, useLive } from '../store';
import { draftSize } from '../lib/draft';

/** A facet with a draft says so, above the canvas (DIA-9). */
export function DraftBar() {
  const live = useLive();
  const { mod, facet } = useCurrent();
  const draft = useDraft(mod?.id, facet);
  const discardDraft = useStore((s) => s.discardDraft);
  const changes = draftSize(draft);
  if (!mod || !facet || !changes) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-[#d8c79a]/25 bg-[#d8c79a]/[0.06] py-1 pl-4 pr-2 text-xs text-fg/90" data-testid="draft-bar" role="status">
      <PenLine size={13} className="shrink-0 text-[#d8c79a]" />
      <span className="min-w-0 truncate"><b className="font-semibold">Draft: {changes} change{changes === 1 ? '' : 's'}</b> — waiting for an agent to formalize{live ? '' : ' · saved in this browser only'}</span>
      <button className="ml-auto h-7 shrink-0 rounded-full border border-line2 px-2.5 text-xs text-mute hover:bg-white/[0.06] hover:text-fg" data-testid="draft-discard" onClick={() => discardDraft(mod.id, facet.id)}>Discard</button>
    </div>
  );
}
