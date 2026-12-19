// The inspector: a block's popup (Block.tsx) or the module's (Module.tsx). Split by concern (WI-0039).
import { useStore, useCurrent, useDraft } from '../../store';
import { mergeDraft } from '../../lib/draft';
import { NodeInspector } from './Block';
import { ModuleInspector } from './Module';

export function InspectorContent() {
  const { mod, facet } = useCurrent();
  const selected = useStore((s) => s.selected);
  const info = useStore((s) => s.info);
  const draft = useDraft(mod?.id, facet);
  const node = facet && selected ? mergeDraft(facet, draft).nodes.find((n) => n.id === selected) : undefined;
  if (!mod) return null;
  if (node && !info) return <NodeInspector key={`${mod.id}|${facet!.id}|${node.id}`} mod={mod} facet={facet!} node={node} />;
  return <ModuleInspector mod={mod} />;
}
