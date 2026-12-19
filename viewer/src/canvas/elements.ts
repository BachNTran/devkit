// The React Flow nodes and edges for a facet: layout positions, the draft merged over the facet,
// review state, open-feedback counts. Split out of Canvas.tsx (WI-0039).
import { useMemo } from 'react';
import { type Node, type Edge } from '@xyflow/react';
import { useStore, effectiveReview, allFeedback } from '../store';
import type { DNode, DEdge } from '../lib/draft';
import { sizeOf, kindOf } from '../lib/measure';
import { type Layout } from '../lib/layout';
import { drillTarget, findWorkItem, findRelease, isOpenQuestion, type ModelIndex } from '../lib/model';
import type { FacetView, ModuleView } from '../types';
import type { FNodeData } from './nodes';
import type { FEdgeData } from './edges';

export function useFlowElements(a: {
  ix: ModelIndex; mod: ModuleView | undefined; facet: FacetView | undefined; merged: { nodes: DNode[]; edges: DEdge[] } | null;
  current: Layout | null; selected: string | null; editable: boolean; isPhone: boolean;
  dragPos: Record<string, { x: number; y: number }>;
}): { nodes: Node[]; edges: Edge[] } {
  const { ix, mod, facet, merged, current, selected, editable, isPhone, dragPos } = a;
  const approvals = useStore((s) => s.approvals);
  const model = useStore((s) => s.model);
  const localFb = useStore((s) => s.localFeedback);
  // open feedback per block on this facet; a module block also counts feedback on the module it stands for
  const fb = useMemo(() => {
    const m = new Map<string, number>();
    if (!mod || !facet) return m;
    const open = allFeedback(model, localFb).filter((f) => f.status === 'open');
    for (const n of facet.nodes) {
      const c = open.filter((f) => (f.module === mod.id && f.block === n.id && (!f.facet || f.facet === facet.id))
        || (n.kind === 'module' && n.module && n.module !== mod.id && f.module === n.module && !f.block)).length;
      if (c) m.set(n.id, c);
    }
    return m;
  }, [model, localFb, mod, facet]);
  const hotEdges = useMemo(() => {
    const s = new Set<string>();
    if (!facet || !selected) return s;
    for (const e of merged?.edges ?? facet.edges) if (e.from === selected || e.to === selected) s.add(e.id);
    return s;
  }, [facet, merged, selected]);

  const nodes = useMemo<Node[]>(() => {
    if (!current || !facet || !mod || !merged) return [];
    const out: Node[] = [];
    const sorted = [...merged.nodes].sort((a, b) => (current.nodes.get(a.id)?.depth ?? 0) - (current.nodes.get(b.id)?.depth ?? 0));
    for (const n of sorted) {
      let l = current.nodes.get(n.id);
      if (!l && n.at) {
        // a block added in the draft: placed where the human put it, outside the layout
        const b = sizeOf(n, isPhone);
        const at = dragPos[n.id] ?? n.at;
        l = { id: n.id, x: at.x, y: at.y, w: b.w, h: b.h, lines: b.lines, depth: 0 };
      }
      if (!l) continue;
      if (n.draft === 'edited' && n.label !== facet.nodes.find((x) => x.id === n.id)?.label) {
        // renamed in the draft: grow the box around its centre so the new label fits
        const b = sizeOf(n, isPhone);
        if (b.w > l.w || b.h > l.h) {
          const w = Math.max(b.w, l.w), h = Math.max(b.h, l.h);
          l = { ...l, x: l.x - (w - l.w) / 2, y: l.y - (h - l.h) / 2, w, h };
        }
      }
      const k = kindOf(n);
      const review = effectiveReview(approvals, mod.id, facet, n);
      const isSel = n.id === selected;
      if (k === 'group') {
        out.push({
          id: n.id, type: 'fgroup', position: { x: l.x, y: l.y }, parentId: l.parent, selected: isSel,
          data: { node: n, w: l.w, h: l.h, dir: current.dir, review, feedback: fb.get(n.id), draft: n.draft }, width: l.w, height: l.h, style: { width: l.w, height: l.h },
          draggable: false, connectable: false, zIndex: l.depth,
        });
        continue;
      }
      const dt = drillTarget(ix, n, mod.id);
      const target = n.module ? ix.model.modules[n.module] : n.id === 'self' ? mod : undefined;
      const data: FNodeData = {
        node: n, w: l.w, h: l.h, dir: current.dir, review, drill: !!dt.view, drillBlocked: !!dt.reason,
        layer: target?.layer ?? (k === 'module' ? mod.layer : undefined), kindLabel: target?.kind,
        children: target?.children.length,
        draft: n.draft, feedback: fb.get(n.id), editable,
      };
      if (k === 'workitem') {
        const w = findWorkItem(ix, n);
        data.itemId = w?.id;
        data.workStatus = w?.status ?? n.status;
        data.owner = w?.owner;
        data.openQ = w ? isOpenQuestion(w) : false;
      }
      if (k === 'release') {
        const r = findRelease(ix, n);
        data.locked = !!r && (r.status !== 'planning' || !!r.locked_at);
      }
      out.push({
        id: n.id, type: 'facet', position: { x: l.x, y: l.y }, parentId: l.parent, selected: isSel, data,
        width: l.w, height: l.h, style: { width: l.w, height: l.h }, draggable: n.draft === 'added', connectable: editable && n.draft !== 'removed', zIndex: 10 + l.depth,
      });
    }
    return out;
  }, [current, facet, merged, mod, approvals, selected, ix, fb, editable, dragPos, isPhone]);

  const edges = useMemo<Edge[]>(() => {
    if (!current || !facet || !merged) return [];
    const has = new Set(merged.nodes.map((n) => n.id));
    const moved = new Set(merged.nodes.filter((n) => n.at).map((n) => n.id));
    const gone = new Set(merged.nodes.filter((n) => n.draft === 'removed').map((n) => n.id));
    return merged.edges
      .filter((e) => has.has(e.from) && has.has(e.to))
      .map((e) => {
        const le = current.edges.get(e.id);
        // a route from the layout is only valid while both ends are where the layout put them
        const routed = !e.draft || e.draft === 'removed' ? le : undefined;
        const pts = routed && !moved.has(e.from) && !moved.has(e.to) ? routed.points : undefined;
        const data: FEdgeData = {
          kind: e.kind, label: e.label, points: pts, labelAt: pts ? le?.label : undefined, hot: hotEdges.has(e.id),
          dim: !!selected && hotEdges.size > 0 && !hotEdges.has(e.id), draft: gone.has(e.from) || gone.has(e.to) ? 'removed' : e.draft, editable,
        };
        return { id: e.id, source: e.from, target: e.to, type: 'facet', data, selectable: editable, focusable: false, zIndex: data.hot ? 30 : 5 };
      });
  }, [current, facet, merged, hotEdges, selected, editable]);

  return { nodes, edges };
}
