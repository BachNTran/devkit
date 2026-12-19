import { useStore } from '../store';
import { findNodeFor } from './model';
import { addNode } from './draft';

/** Open `module` on the first facet in `prefer` that exists, and select the node standing for `entity`. */
export function goEntity(module: string, prefer: string[], entity: string) {
  const s = useStore.getState();
  const ix = s.ix;
  if (!ix) return;
  const m = ix.model.modules[module];
  if (!m) return;
  const f = prefer.map((p) => m.facets.find((x) => x.id === p || x.viewpoint === p)).find(Boolean);
  const n = findNodeFor(f, entity);
  const same = s.module === module && s.facet === (f?.id ?? s.facet);
  s.navigate({ module, facet: f?.id ?? '' }, { select: n?.id ?? null });
  if (n) setTimeout(() => useStore.getState().focusNode(n.id), same ? 0 : 420);
}

export function goModule(module: string, facet = '') {
  useStore.getState().navigate({ module, facet });
}

/** Sketch a new block on the current facet at `flow` (canvas coordinates), then open its editor. */
export function addBlockAt(flow: { x: number; y: number }) {
  const s = useStore.getState();
  const facet = s.ix?.model.modules[s.module]?.facets.find((f) => f.id === s.facet);
  if (!facet) return;
  let id = '';
  const d = s.changeDraft(s.module, facet, (cur) => {
    const r = addNode(facet, cur, { x: flow.x - 70, y: flow.y - 19 });
    id = r.id;
    return r.draft;
  });
  if (!d || !id) return;
  s.select(id);
  s.set({ menu: null, dialog: { kind: 'edit', module: s.module, facet: facet.id, node: id } });
}

/** Open the work view on one item. */
export function goItem(id: string) {
  const s = useStore.getState();
  const ix = s.ix;
  if (!ix) return;
  const root = ix.root;
  const f = ix.model.modules[root]?.facets.find((x) => x.viewpoint === 'work' || x.id === 'work');
  const node = f?.nodes.find((n) => n.id === `wi:${id}` || (n.data as { id?: string } | undefined)?.id === id);
  const same = s.module === root && s.facet === f?.id;
  s.set({ panel: null });
  s.navigate({ module: root, facet: f?.id ?? '' }, { select: node?.id ?? null });
  if (node) setTimeout(() => useStore.getState().focusNode(node.id), same ? 0 : 420);
}
