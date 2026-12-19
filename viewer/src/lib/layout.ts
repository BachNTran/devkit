// Auto-layout with ELK (layered, hierarchical). Results are cached per
// (model version, module, facet, direction).
import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkNode, ElkExtendedEdge } from 'elkjs/lib/elk-api';
import type { FacetView } from '../types';
import { kindOf, labelSize, sizeOf } from './measure';

export type Dir = 'RIGHT' | 'DOWN';
export interface Pt { x: number; y: number }
export interface LNode { id: string; x: number; y: number; w: number; h: number; parent?: string; lines: number; depth: number }
export interface LEdge { id: string; points?: Pt[]; label?: Pt }
export interface Layout { dir: Dir; nodes: Map<string, LNode>; edges: Map<string, LEdge>; width: number; height: number }

const elk = new ELK();
const cache = new Map<string, Promise<Layout>>();

const GROUP_PAD = '[top=36,left=16,bottom=16,right=16]';

export function layoutFacet(version: number, module: string, f: FacetView, dir: Dir, aspect: number, compact = false): Promise<Layout> {
  const key = `${version}|${module}|${f.id}|${dir}|${aspect > 1 ? 'w' : 'n'}|${compact ? 'c' : 'r'}`;
  let p = cache.get(key);
  if (!p) {
    p = run(f, dir, aspect, compact).catch((e) => {
      cache.delete(key);
      throw e;
    });
    cache.set(key, p);
  }
  return p;
}

function groupsOf(f: FacetView) {
  const ids = new Set(f.nodes.map((n) => n.id));
  const isGroup = new Set(f.nodes.filter((n) => kindOf(n) === 'group').map((n) => n.id));
  const parentOf = new Map<string, string>();
  for (const n of f.nodes) {
    if (n.group && n.group !== n.id && ids.has(n.group) && isGroup.has(n.group)) parentOf.set(n.id, n.group);
  }
  // break cycles
  for (const id of [...parentOf.keys()]) {
    const seen = new Set<string>([id]);
    let cur = parentOf.get(id);
    while (cur) {
      if (seen.has(cur)) {
        parentOf.delete(id);
        break;
      }
      seen.add(cur);
      cur = parentOf.get(cur);
    }
  }
  return { ids, isGroup, parentOf };
}

async function run(f: FacetView, dir: Dir, aspect: number, compact: boolean): Promise<Layout> {
  const { ids, isGroup, parentOf } = groupsOf(f);
  const edges = f.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  const sizes = new Map(f.nodes.map((n) => [n.id, sizeOf(n, compact)]));

  // authored positions win when every non-group node has one
  if (f.layout && f.nodes.filter((n) => !isGroup.has(n.id)).every((n) => f.layout![n.id])) {
    return fromAuthored(f, dir, sizes, parentOf, isGroup);
  }

  const hasEdges = edges.length > 0;
  const elkById = new Map<string, ElkNode>();
  for (const n of f.nodes) {
    const s = sizes.get(n.id)!;
    const en: ElkNode = isGroup.has(n.id)
      ? { id: n.id, children: [], layoutOptions: { 'elk.padding': GROUP_PAD } }
      : { id: n.id, width: s.w, height: s.h };
    elkById.set(n.id, en);
  }
  const root: ElkNode = { id: '__root', children: [] };
  for (const n of f.nodes) {
    const p = parentOf.get(n.id);
    (p ? elkById.get(p)!.children! : root.children!).push(elkById.get(n.id)!);
  }
  // empty groups still need a size
  for (const id of isGroup) {
    const g = elkById.get(id)!;
    if (!g.children!.length) {
      g.width = 160;
      g.height = 56;
    }
  }

  if (hasEdges) {
    root.layoutOptions = {
      'elk.algorithm': 'layered',
      'elk.direction': dir,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': dir === 'RIGHT' ? '72' : '56',
      'elk.spacing.nodeNode': dir === 'RIGHT' ? '26' : compact ? '22' : '34',
      'elk.spacing.edgeNode': '18',
      'elk.spacing.edgeEdge': '12',
      'elk.layered.spacing.edgeNodeBetweenLayers': '22',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '12',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.cycleBreaking.strategy': 'DEPTH_FIRST',
      'elk.edgeLabels.placement': 'CENTER',
      'elk.spacing.componentComponent': '48',
      'elk.json.edgeCoords': 'ROOT',
      'elk.padding': '[top=24,left=24,bottom=24,right=24]',
    };
    // a container no edge reaches into (e.g. a repo of standards on the system view) is packed into
    // a rectangle instead of one long rank; it is laid out on its own, so nothing routes through it
    const touched = new Set(edges.flatMap((e) => [e.from, e.to]));
    const reached = (id: string): boolean => touched.has(id) || [...parentOf.entries()].some(([c, p]) => p === id && reached(c));
    for (const id of isGroup) {
      const g = elkById.get(id)!;
      if (!g.children!.length || reached(id)) continue;
      const n = g.children!.length;
      g.layoutOptions = {
        ...g.layoutOptions, 'elk.hierarchyHandling': 'SEPARATE_CHILDREN', 'elk.algorithm': 'rectpacking',
        'elk.aspectRatio': String(n > 6 ? Math.max(0.9, aspect) : aspect), 'elk.spacing.nodeNode': '16',
      };
    }
    root.edges = edges.map<ElkExtendedEdge>((e) => ({
      id: e.id,
      sources: [e.from],
      targets: [e.to],
      labels: e.label ? [{ text: e.label, ...dims(labelSize(e.label)) }] : undefined,
    }));
  } else {
    // nothing connects: pack blocks in a readable rectangle instead of one long rank
    const pack = { 'elk.algorithm': 'rectpacking', 'elk.aspectRatio': String(aspect), 'elk.spacing.nodeNode': '16' };
    root.layoutOptions = { ...pack, 'elk.spacing.nodeNode': '28', 'elk.padding': '[top=24,left=24,bottom=24,right=24]' };
    for (const id of isGroup) {
      const g = elkById.get(id)!;
      const n = g.children!.length;
      g.layoutOptions = { ...pack, 'elk.aspectRatio': String(n > 6 ? Math.max(0.6, aspect * 0.9) : aspect), 'elk.padding': GROUP_PAD };
    }
  }

  const out = await elk.layout(root);
  const nodes = new Map<string, LNode>();
  const walk = (n: ElkNode, parent: string | undefined, depth: number) => {
    for (const c of n.children ?? []) {
      const s = sizes.get(c.id)!;
      nodes.set(c.id, { id: c.id, x: c.x ?? 0, y: c.y ?? 0, w: c.width ?? s.w, h: c.height ?? s.h, parent, lines: s.lines, depth });
      walk(c, c.id, depth + 1);
    }
  };
  walk(out, undefined, 0);
  const eout = new Map<string, LEdge>();
  for (const e of (out.edges ?? []) as ElkExtendedEdge[]) {
    const sec = e.sections?.[0];
    const points = sec ? [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint] : undefined;
    const lab = e.labels?.[0];
    eout.set(e.id, {
      id: e.id,
      points,
      label: lab && lab.x !== undefined ? { x: lab.x + (lab.width ?? 0) / 2, y: (lab.y ?? 0) + (lab.height ?? 0) / 2 } : undefined,
    });
  }
  return { dir, nodes, edges: eout, width: out.width ?? 0, height: out.height ?? 0 };
}

const dims = (s: { w: number; h: number }) => ({ width: s.w, height: s.h });

function fromAuthored(
  f: FacetView,
  dir: Dir,
  sizes: Map<string, ReturnType<typeof sizeOf>>,
  parentOf: Map<string, string>,
  isGroup: Set<string>,
): Layout {
  const abs = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const n of f.nodes) {
    if (isGroup.has(n.id)) continue;
    const p = f.layout![n.id];
    const s = sizes.get(n.id)!;
    abs.set(n.id, { x: p.x, y: p.y, w: s.w, h: s.h });
  }
  // groups = bounding box of members (deepest first)
  const depthOf = (id: string) => {
    let d = 0;
    let c = parentOf.get(id);
    while (c) {
      d++;
      c = parentOf.get(c);
    }
    return d;
  };
  const groups = [...isGroup].sort((a, b) => depthOf(b) - depthOf(a));
  for (const g of groups) {
    const mem = [...parentOf.entries()].filter(([, p]) => p === g).map(([c]) => abs.get(c)).filter(Boolean) as { x: number; y: number; w: number; h: number }[];
    if (f.layout![g] && !mem.length) {
      abs.set(g, { ...f.layout![g], w: 160, h: 56 });
      continue;
    }
    if (!mem.length) {
      abs.set(g, { x: 0, y: -100, w: 160, h: 56 });
      continue;
    }
    const x0 = Math.min(...mem.map((m) => m.x)) - 16;
    const y0 = Math.min(...mem.map((m) => m.y)) - 36;
    const x1 = Math.max(...mem.map((m) => m.x + m.w)) + 16;
    const y1 = Math.max(...mem.map((m) => m.y + m.h)) + 16;
    abs.set(g, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  const nodes = new Map<string, LNode>();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of f.nodes) {
    const a = abs.get(n.id)!;
    const p = parentOf.get(n.id);
    const pa = p ? abs.get(p) : undefined;
    nodes.set(n.id, { id: n.id, x: pa ? a.x - pa.x : a.x, y: pa ? a.y - pa.y : a.y, w: a.w, h: a.h, parent: p, lines: sizes.get(n.id)!.lines, depth: depthOf(n.id) });
    minX = Math.min(minX, a.x); minY = Math.min(minY, a.y);
    maxX = Math.max(maxX, a.x + a.w); maxY = Math.max(maxY, a.y + a.h);
  }
  return { dir, nodes, edges: new Map(), width: maxX - minX, height: maxY - minY };
}
