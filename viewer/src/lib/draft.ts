// SPEC §3.2 — a draft is a sketch beside an authored facet (DIA-9). The viewer only
// ever writes draft ops; it never changes the facet. These helpers are pure.
import type { DraftEdgeOp, DraftNodeOp, EdgeView, FacetDraft, FacetView, NodeView, SketchMark } from '../types';
import type { FacetDraft as FileDraft } from '../../../contract/index.ts';

export type DraftMark = 'added' | 'edited' | 'removed';
export type DNode = NodeView & { draft?: DraftMark; draftText?: string; at?: { x: number; y: number } };
export type DEdge = EdgeView & { draft?: DraftMark };

/** A draft as read from the model (op lists optional in the file) as the viewer works on it. */
export const normDraft = (d?: FileDraft | null): FacetDraft | null => (d ? { ...d, nodes: d.nodes ?? [], edges: d.edges ?? [] } : null);

export const emptyDraft = (facet: string): FacetDraft => ({ devkit: 1, facet, nodes: [], edges: [] });
export const draftSize = (d?: FacetDraft | null) => (d ? d.nodes.length + d.edges.length + (d.marks?.length ?? 0) : 0);

/** The facet with its draft laid over it. Removed blocks and links stay, marked, so the human sees what goes. */
export function mergeDraft(f: FacetView, d?: FacetDraft | null): { nodes: DNode[]; edges: DEdge[] } {
  if (!d || draftSize(d) === 0) return { nodes: f.nodes, edges: f.edges };
  const nodeOps = new Map<string, DraftNodeOp[]>();
  for (const o of d.nodes) nodeOps.set(o.id, [...(nodeOps.get(o.id) ?? []), o]);
  const real = new Set(f.nodes.map((n) => n.id));
  const nodes: DNode[] = f.nodes.map((n) => {
    const ops = nodeOps.get(n.id);
    if (!ops) return n;
    if (ops.some((o) => o.op === 'remove')) return { ...n, draft: 'removed' };
    const e = ops.filter((o) => o.op === 'edit').reduce<DraftNodeOp | null>((a, o) => ({ ...(a ?? {}), ...o }), null);
    if (!e) return n;
    return { ...n, label: e.label ?? n.label, kind: e.kind ?? n.kind, draft: 'edited', draftText: e.text };
  });
  for (const o of d.nodes) {
    if (o.op !== 'add' || real.has(o.id)) continue;
    nodes.push({
      id: o.id, kind: o.kind ?? 'step', label: o.label ?? o.id, hash: '', review: 'n/a',
      draft: 'added', draftText: o.text, at: { x: o.x ?? 0, y: o.y ?? 0 },
    });
  }
  const has = new Set(nodes.map((n) => n.id));
  const removedEdges = new Set(d.edges.filter((o) => o.op === 'remove').map((o) => o.id));
  const edges: DEdge[] = f.edges.map((e) => (removedEdges.has(e.id) ? { ...e, draft: 'removed' } : e));
  const realE = new Set(f.edges.map((e) => e.id));
  for (const o of d.edges) {
    if (o.op !== 'add' || realE.has(o.id) || !o.from || !o.to || !has.has(o.from) || !has.has(o.to)) continue;
    edges.push({ id: o.id, from: o.from, to: o.to, kind: o.kind ?? 'flow', label: o.label, draft: 'added' });
  }
  return { nodes, edges };
}

function nextId(prefix: string, taken: Iterable<string>) {
  const t = new Set(taken);
  let i = 1;
  while (t.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

const stamp = (d: FacetDraft): FacetDraft => ({ ...d, devkit: 1, updated: new Date().toISOString(), by: 'human' });

export function addNode(f: FacetView, d: FacetDraft, at: { x: number; y: number }, label = 'New block', kind = 'step'): { draft: FacetDraft; id: string } {
  const id = nextId('d-', [...f.nodes.map((n) => n.id), ...d.nodes.map((o) => o.id)]);
  const op: DraftNodeOp = { op: 'add', id, kind, label, x: Math.round(at.x), y: Math.round(at.y) };
  return { draft: stamp({ ...d, nodes: [...d.nodes, op] }), id };
}

export function editNode(f: FacetView, d: FacetDraft, id: string, patch: { label?: string; text?: string }): FacetDraft {
  const add = d.nodes.find((o) => o.op === 'add' && o.id === id);
  if (add) return stamp({ ...d, nodes: d.nodes.map((o) => (o === add ? { ...o, ...patch } : o)) });
  const orig = f.nodes.find((n) => n.id === id);
  if (!orig) return d;
  const prev = d.nodes.find((o) => o.op === 'edit' && o.id === id);
  const next: DraftNodeOp = { ...(prev ?? { op: 'edit', id }), ...patch };
  // an edit that changes nothing is no edit
  if (next.label === orig.label) delete next.label;
  if (next.text !== undefined && !next.text.trim()) delete next.text;
  const rest = d.nodes.filter((o) => o !== prev);
  return stamp({ ...d, nodes: next.label === undefined && next.text === undefined ? rest : [...rest, next] });
}

export function moveNode(d: FacetDraft, id: string, at: { x: number; y: number }): FacetDraft {
  return stamp({ ...d, nodes: d.nodes.map((o) => (o.op === 'add' && o.id === id ? { ...o, x: Math.round(at.x), y: Math.round(at.y) } : o)) });
}

export function removeNode(f: FacetView, d: FacetDraft, id: string): FacetDraft {
  const added = d.nodes.some((o) => o.op === 'add' && o.id === id);
  const nodes = d.nodes.filter((o) => o.id !== id);
  const edges = d.edges.filter((o) => !(o.op === 'add' && (o.from === id || o.to === id)));
  if (!added && f.nodes.some((n) => n.id === id)) nodes.push({ op: 'remove', id });
  return stamp({ ...d, nodes, edges });
}

/** Undo a draft remove of a real block. */
export function restoreNode(d: FacetDraft, id: string): FacetDraft {
  return stamp({ ...d, nodes: d.nodes.filter((o) => !(o.op === 'remove' && o.id === id)) });
}

export function addEdge(f: FacetView, d: FacetDraft, from: string, to: string, label?: string): { draft: FacetDraft; id: string | null } {
  if (from === to) return { draft: d, id: null };
  const { edges } = mergeDraft(f, d);
  if (edges.some((e) => e.from === from && e.to === to && e.draft !== 'removed')) return { draft: d, id: null };
  const id = nextId('de-', [...f.edges.map((e) => e.id), ...d.edges.map((o) => o.id)]);
  const op: DraftEdgeOp = { op: 'add', id, from, to, kind: 'flow' };
  if (label) op.label = label;
  return { draft: stamp({ ...d, edges: [...d.edges, op] }), id };
}

export function removeEdge(f: FacetView, d: FacetDraft, id: string): FacetDraft {
  const added = d.edges.some((o) => o.op === 'add' && o.id === id);
  const edges = d.edges.filter((o) => o.id !== id);
  if (!added && f.edges.some((e) => e.id === id)) edges.push({ op: 'remove', id });
  return stamp({ ...d, edges });
}

export function restoreEdge(d: FacetDraft, id: string): FacetDraft {
  return stamp({ ...d, edges: d.edges.filter((o) => !(o.op === 'remove' && o.id === id)) });
}

// ---- DIA-12: sketch marks (any facet; each entry is the mark's current state) ----
export function nextMarkId(d: FacetDraft): string {
  const n = Math.max(0, ...(d.marks ?? []).map((m) => Number(/^m-(\d+)$/.exec(m.id)?.[1] ?? 0)));
  return `m-${n + 1}`;
}
const round = (m: SketchMark): SketchMark => {
  const r = (v?: number) => (v === undefined ? undefined : Math.round(v));
  const out: SketchMark = { ...m, x: r(m.x)!, y: r(m.y)! };
  for (const k of ['w', 'h', 'x2', 'y2'] as const) if (m[k] !== undefined) out[k] = r(m[k]);
  if (m.points) out.points = m.points.map(([x, y]) => [Math.round(x), Math.round(y)]);
  return out;
};
export function upsertMark(d: FacetDraft, m: SketchMark): FacetDraft {
  const marks = d.marks ?? [];
  const i = marks.findIndex((x) => x.id === m.id);
  return stamp({ ...d, marks: i < 0 ? [...marks, round(m)] : marks.map((x, j) => (j === i ? round(m) : x)) });
}
export function removeMark(d: FacetDraft, id: string): FacetDraft {
  return stamp({ ...d, marks: (d.marks ?? []).filter((m) => m.id !== id) });
}

/** Move a mark by (dx, dy) in canvas coordinates. */
export function moveMark(m: SketchMark, dx: number, dy: number): SketchMark {
  const out: SketchMark = { ...m, x: m.x + dx, y: m.y + dy };
  if (m.x2 !== undefined) out.x2 = m.x2 + dx;
  if (m.y2 !== undefined) out.y2 = m.y2 + dy;
  if (m.points) out.points = m.points.map(([x, y]) => [x + dx, y + dy]);
  return out;
}

export const MIN_MARK = 24;
/** Resize a mark by one of its handles: `se` (box, ellipse, note corner), or an arrow's `start` / `end`. */
export function resizeMark(m: SketchMark, handle: 'se' | 'start' | 'end', p: { x: number; y: number }): SketchMark {
  if (m.type === 'arrow') return handle === 'start' ? { ...m, x: p.x, y: p.y } : { ...m, x2: p.x, y2: p.y };
  if (m.type === 'pen') return m;
  return { ...m, w: Math.max(MIN_MARK, p.x - m.x), h: Math.max(MIN_MARK, p.y - m.y) };
}
