// A block's popup (DOC-8): label and markdown text first, the rest behind Details.
import { ArrowRight, ChevronRight, FileText, ShieldCheck, PenLine, MousePointerClick } from 'lucide-react';
import { useStore, effectiveReview, approvalKey, useFeedback, feedbackOn, useLive } from '../../store';
import type { FacetView, ModuleView, NodeView } from '../../types';
import { type DNode } from '../../lib/draft';
import { drillTarget, findRequirement, findWorkItem, type ModelIndex } from '../../lib/model';
import { kindOf } from '../../lib/measure';
import { layerColor, statusLabel, viewpointIcon, REVIEW, DRAFT_TEXT } from '../../lib/theme';
import { Button, Chip, KV, Md, OriginBadge, Section, StatusBadge } from '../bits';
import { itemOrigin, moduleOrigin, type Origin } from '../../lib/origin';
import { CodeLink } from '../CodeView';
import { FeedbackList } from './Feedback';
import { RequirementBlock, TestBlock, ArtifactBlock, ReleaseBlock } from './Entities';
import { WorkItemThread, WorkItemBlock } from './WorkItem';

// ------------------------------------------------------------------ node
export function NodeInspector({ mod, facet, node }: { mod: ModuleView; facet: FacetView; node: DNode }) {
  const live = useLive();
  const ix = useStore((s) => s.ix)!;
  const approvals = useStore((s) => s.approvals);
  const navigate = useStore((s) => s.navigate);
  const fb = useFeedback();
  const k = kindOf(node);
  const real = facet.nodes.find((n) => n.id === node.id);
  const review = real ? effectiveReview(approvals, mod.id, facet, real) : 'n/a';
  const locallyApproved = !!approvals[approvalKey(mod.id, facet.id, node.id)] && review === 'approved' && node.review !== 'approved';
  const dt = real ? drillTarget(ix, real, mod.id) : { view: null, reason: undefined };
  const target = dt.view ? ix.model.modules[dt.view.module] : undefined;
  // a module block also carries the feedback left on the module it stands for (same rule as its count on the canvas)
  const items = [...feedbackOn(fb, mod.id, facet.id, node.id), ...(k === 'module' && target && target.id !== mod.id ? feedbackOn(fb, target.id) : [])];

  const nOpen = items.filter((f) => f.status === 'open').length;
  const hints = [
    review === 'changed' ? 'changed' : review === 'new' ? 'new' : '',
    node.draft ? DRAFT_TEXT[node.draft] : '',
    nOpen ? `${nOpen} feedback` : '',
    node.status ? statusLabel(node.status) : '',
  ].filter(Boolean);

  // DOC-8: the label and its text first; everything else on demand
  return (
    <div data-testid="inspector-node">
      <div className="px-4 pb-1 pt-4">
        <h2 className="pr-8 text-[16px] font-semibold leading-snug text-fg [overflow-wrap:anywhere]" data-testid="inspector-title">{node.label}</h2>
        <div className="mt-1" data-testid="inspector-origin"><OriginBadge o={nodeOrigin(ix, node, mod.id)} /></div>
      </div>
      {blockSource(ix, node) || !entityText(ix, node) ? <BlockText ix={ix} node={node} /> : (
        <div className="px-4 pb-2 text-sm leading-relaxed text-fg/90" data-testid="entity-text">{entityText(ix, node)}</div>
      )}
      {(dt.view || dt.reason) && (
        <div className="px-4 pb-2 pt-1">
          <Button primary disabled={!dt.view} data-testid="open" onClick={() => dt.view && navigate(dt.view)} className="flex-1 md:flex-none">
            Open {target && dt.view?.module !== mod.id ? 'module' : 'facet'} <ArrowRight size={14} />
          </Button>
          {dt.reason && <div className="mt-2 text-xs text-[#e39a4f]">{dt.reason}</div>}
        </div>
      )}
      {k === 'workitem' && <WorkItemThread ix={ix} node={node} />}

      <Details hints={hints}>
        <div className="px-4 pb-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip mono>{node.kind}</Chip>
            {node.status && <StatusBadge status={node.status} />}
            {review === 'changed' && <Chip c={REVIEW}>changed</Chip>}
            {review === 'new' && <Chip c="#5eead4">new</Chip>}
            {node.draft && <Chip c="#d8c79a"><PenLine size={10} />{DRAFT_TEXT[node.draft]}</Chip>}
          </div>
          {(review === 'changed' || review === 'new') && (
            <div className="mt-2 flex items-center gap-1.5 text-xs text-mute" data-testid="review-note">
              <MousePointerClick size={13} className="shrink-0" style={{ color: REVIEW }} />
              {review === 'changed' ? 'Changed since it was last approved.' : 'Never approved.'} Right-click the block to approve.
            </div>
          )}
          {node.draft && <div className="mt-2 text-xs text-mute">Draft — waiting for an agent to formalize it into the facet.</div>}
          {locallyApproved && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-mute" data-testid="approved-note">
              <ShieldCheck size={14} className="text-[#a3e635]" /> Approved {live ? '' : '— preview, not saved'}
            </div>
          )}
        </div>

        {items.length > 0 && <FeedbackList items={items} testid="block-feedback" />}

        {target && <TargetCard ix={ix} target={target} facetHint={dt.view?.facet} />}

        {k === 'requirement' && <RequirementBlock ix={ix} node={node} />}
        {k === 'test' && <TestBlock ix={ix} node={node} />}
        {k === 'artifact' && <ArtifactBlock node={node} module={mod.id} />}
        {k === 'workitem' && <WorkItemBlock ix={ix} node={node} />}
        {k === 'release' && <ReleaseBlock ix={ix} node={node} facet={facet} />}

        {!!node.source?.length && (
          <Section title="Source">
            <ul className="space-y-1">
              {node.source.map((s) => (
                <li key={s} className="flex items-center gap-2 font-mono text-xs text-fg/85 [overflow-wrap:anywhere]"><FileText size={12} className="shrink-0 text-dim" /><CodeLink module={mod.id} path={s} /></li>
              ))}
            </ul>
          </Section>
        )}
        {!!node.tags?.length && (
          <Section title="Tags">
            <div className="flex flex-wrap gap-1.5">{node.tags.map((t) => <Chip key={t}>{t}</Chip>)}</div>
          </Section>
        )}
        <Section title="Block">
          <KV k="id"><span className="font-mono text-xs">{node.id}</span></KV>
          <KV k="facet">{facet.title}{facet.derived ? ' · derived' : ''}</KV>
          {textWhere(ix, node) && <KV k="text"><span className="font-mono text-xs">{textWhere(ix, node)}</span></KV>}
          {node.hash && <KV k="hash"><span className="font-mono text-xs">{node.hash}</span></KV>}
        </Section>
      </Details>
    </div>
  );
}

/** The "Details" fold (DOC-8). Its open state is kept while moving between blocks. */
function Details({ hints, children }: { hints: string[]; children: React.ReactNode }) {
  const open = useStore((s) => s.details);
  const set = useStore((s) => s.set);
  return (
    <div className="mt-2 border-t border-line" data-testid="details" data-open={open ? '1' : '0'}>
      <button
        aria-expanded={open} onClick={() => set({ details: !open })} data-testid="details-toggle"
        className="flex min-h-[44px] w-full items-center gap-2 px-4 text-left text-xs text-mute hover:bg-white/[0.03] hover:text-fg md:min-h-[38px]"
      >
        <ChevronRight size={14} className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="font-medium">Details</span>
        {!!hints.length && <span className="min-w-0 truncate text-dim">· {hints.join(' · ')}</span>}
      </button>
      {open && <div data-testid="details-body">{children}</div>}
    </div>
  );
}

function blockSource(ix: ModelIndex, node: DNode): { md: string; from: 'draft' | 'doc' | 'readme' | 'detail'; where: string } | null {
  const readme = node.kind === 'module' && node.module ? ix.model.modules[node.module]?.readme : undefined;
  if (node.draftText) return { md: node.draftText, from: 'draft', where: 'draft — not formalized yet' };
  if (node.doc?.markdown) return { md: node.doc.markdown, from: 'doc', where: `${node.doc.path}${node.doc.anchor ? `#${node.doc.anchor}` : ''}` };
  if (readme) return { md: readme, from: 'readme', where: `${ix.model.modules[node.module!]?.path || node.module}/${ix.model.modules[node.module!]?.readmeFile ?? 'README.md'}` };
  if (node.detail) return { md: node.detail, from: 'detail', where: 'inline text in the facet — no markdown doc yet' };
  return null;
}
const textWhere = (ix: ModelIndex, node: DNode) => blockSource(ix, node)?.where;

/** DOC-7: the words of a block come from markdown. Draft text first, then the doc section, then (module blocks) the README, then legacy inline detail. */
function BlockText({ ix, node }: { ix: ModelIndex; node: DNode }) {
  const src = blockSource(ix, node);
  if (!src) return <div className="px-4 pb-2 text-sm text-dim" data-testid="block-text" data-source="none">No text yet.</div>;
  return (
    <div className="px-4 pb-2 pt-1">
      {(src.from === 'detail' || src.from === 'draft') && (
        <div className="mb-1.5 font-mono text-2xs text-[#e39a4f]" data-testid="block-text-source" title={src.where}>{src.from === 'detail' ? 'inline' : 'draft'}</div>
      )}
      <div data-testid="block-text" data-source={src.from} data-pick={src.from === 'doc' || src.from === 'readme' ? `doc:${src.where}` : undefined} data-pick-label={node.label} className={src.from === 'readme' ? 'max-h-[380px] overflow-y-auto pr-1' : ''}>
        <Md src={src.md} />
      </div>
    </div>
  );
}

/** Read-only: feedback is left from the right-click menu and resolved by an agent (WAY-9). */

function TargetCard({ ix, target, facetHint }: { ix: ModelIndex; target: ModuleView; facetHint?: string }) {
  const navigate = useStore((s) => s.navigate);
  return (
    <Section title="Opens">
      <div className="overflow-hidden" data-testid="target-card">
        <div className="flex">
          <div className="w-[3px] shrink-0" style={{ background: layerColor(target.layer) }} />
          <div className="min-w-0 flex-1 p-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{target.title}</div>
              <StatusBadge status={target.status} />
            </div>
            <div className="mt-0.5 font-mono text-2xs text-dim">{target.id}</div>
            <div className="mt-1.5 text-sm text-mute">{target.summary}</div>
            {!!target.provides.length && (
              <div className="mt-2.5 text-xs">
                <span className="text-dim">provides </span>
                {target.provides.map((p) => <span key={p.id} className="mr-1.5 font-mono text-fg/85">{p.id}</span>)}
              </div>
            )}
            {!!target.requires.length && (
              <div className="mt-1 text-xs">
                <span className="text-dim">requires </span>
                {target.requires.map((r) => <span key={r.interface} className={`mr-1.5 font-mono ${r.resolved ? 'text-fg/85' : 'text-[#e0736b]'}`}>{r.interface}</span>)}
              </div>
            )}
            {target.facets.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {target.facets.map((f) => {
                  const I = viewpointIcon(f.viewpoint);
                  return (
                    <button key={f.id} onClick={() => navigate({ module: target.id, facet: f.id })}
                      className={`fx-btn ${f.id === facetHint ? 'is-on' : ''}`}>
                      <I size={12} /> {f.title}
                    </button>
                  );
                })}
              </div>
            )}
            {target.children.length > 0 && <div className="mt-2.5 text-xs text-dim">{target.children.length} sub-modules · {ix.descendants(target.id)} in total</div>}
          </div>
        </div>
      </div>
    </Section>
  );
}

export function entityText(ix: ModelIndex, node: NodeView): string | undefined {
  const k = kindOf(node);
  if (k === 'requirement') return findRequirement(ix, node)?.text;
  if (k === 'workitem') return findWorkItem(ix, node)?.summary;
  return undefined;
}

/** A work item's thread is its content: shown first, with the reply box. */

/** DIA-18: a module block is its module's, a work item its own (what it touches), anything else the module's it sits in. */
function nodeOrigin(ix: ModelIndex, node: DNode, module: string): Origin | undefined {
  const k = kindOf(node);
  if (k === 'workitem') { const w = findWorkItem(ix, node); if (w) return itemOrigin(ix, w); }
  if (node.module && ix.model.modules[node.module]) return moduleOrigin(ix, node.module);
  return moduleOrigin(ix, module);
}
