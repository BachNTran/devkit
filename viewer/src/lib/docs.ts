// The docs tree on the hub (SPEC §5.4, DOC-14, WI-0068): pure helpers for the Docs page — search, the path to
// a doc, and the engine operations a drag and drop turns into. No React, no fetch.
import type { DocsGroup, DocsLeaf, DocsNode } from '../types';

/** One docs tree operation, as POST /api/docs/tree takes it (SPEC §5.4). */
export type DocsTreeOp =
  | { op: 'create'; tree: string; title: string; parent?: string; index?: number }
  | { op: 'rename'; tree: string; group: string; title: string }
  | { op: 'move'; tree: string; group?: string; doc?: string; parent?: string; index?: number }
  | { op: 'remove'; tree: string; group?: string; doc?: string };

/** Where a row sits: a group of a tree (parent "" = that tree's top level); tree null = Unsorted. */
export interface Container { tree: string | null; parent: string }
export type Drag = { kind: 'doc'; path: string; from: Container } | { kind: 'group'; tree: string; id: string; from: Container };

export const WORKSPACE_TOP: Container = { tree: 'workspace', parent: '' };
export const groupKey = (g: Pick<DocsGroup, 'tree' | 'id'>) => `${g.tree ?? 'unsorted'}:${g.id}`;
/** The container a group's children sit in. */
export const inside = (g: DocsGroup): Container => ({ tree: g.tree, parent: g.id });

export function leaves(nodes: DocsNode[]): DocsLeaf[] {
  return nodes.flatMap((n) => (n.kind === 'doc' ? [n] : leaves(n.children)));
}

/** Keys of the groups on the way to the first place of `path`, outermost first; null when it is nowhere. */
export function pathTo(nodes: DocsNode[], path: string): string[] | null {
  for (const n of nodes) {
    if (n.kind === 'doc') { if (n.path === path) return []; continue; }
    const sub = pathTo(n.children, path);
    if (sub) return [groupKey(n), ...sub];
  }
  return null;
}

/** Search: docs whose title or path has every word of `q`; a group whose title matches keeps all it holds. */
export function filterTree(nodes: DocsNode[], q: string): DocsNode[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return nodes;
  const hit = (s: string) => words.every((w) => s.toLowerCase().includes(w));
  const out: DocsNode[] = [];
  for (const n of nodes) {
    if (n.kind === 'doc') { if (hit(`${n.title} ${n.path}`)) out.push(n); continue; }
    if (hit(n.title)) { out.push(n); continue; }
    const children = filterTree(n.children, q);
    if (children.length) out.push({ ...n, children });
  }
  return out;
}

/** The rows of a container, as the model shows them. */
export function siblings(nodes: DocsNode[], c: Container): DocsNode[] {
  if (c.tree === 'workspace' && c.parent === '') return nodes;
  const find = (list: DocsNode[]): DocsGroup | undefined => {
    for (const n of list) {
      if (n.kind !== 'group') continue;
      if (n.tree === c.tree && n.id === c.parent) return n;
      const sub = find(n.children);
      if (sub) return sub;
    }
    return undefined;
  };
  return find(nodes)?.children ?? [];
}

const same = (n: DocsNode, d: Drag) => (n.kind === 'doc' ? d.kind === 'doc' && n.path === d.path : d.kind === 'group' && n.tree === d.tree && n.id === d.id);

/**
 * The operations for dropping `drag` into `into`, before the row `before` (none: at the end), or a reason it
 * cannot go there. A doc moved to another tree is placed there first, then taken out of the one it left, so a
 * refused place loses nothing. Unsorted means "in no tree".
 */
export function dropOps(docs: DocsNode[], drag: Drag, into: Container, before?: DocsNode | null): DocsTreeOp[] | string {
  if (into.tree === null) {
    if (drag.kind === 'group') return 'A group cannot go to Unsorted; remove it instead.';
    return drag.from.tree ? [{ op: 'remove', tree: drag.from.tree, doc: drag.path }] : [];
  }
  if (before && same(before, drag)) return [];
  // the index counts the rows of the target once the moved one is out (SPEC §5.4); rows the file does not hold
  // (repo groups the engine appended, Unsorted) only come after the file's, so the engine's clamp keeps it right
  const list = siblings(docs, into).filter((n) => !same(n, drag));
  const rowKey = (n: DocsNode) => (n.kind === 'doc' ? `doc:${n.path}` : groupKey(n));
  const at = before ? list.findIndex((n) => rowKey(n) === rowKey(before)) : -1;
  const index = at >= 0 ? at : undefined;
  if (drag.kind === 'group') {
    if (drag.tree !== into.tree) return 'A group moves within its own tree.';
    return [{ op: 'move', tree: drag.tree, group: drag.id, parent: into.parent, index }];
  }
  const ops: DocsTreeOp[] = [{ op: 'move', tree: into.tree, doc: drag.path, parent: into.parent, index }];
  if (drag.from.tree && drag.from.tree !== into.tree) ops.push({ op: 'remove', tree: drag.from.tree, doc: drag.path });
  return ops;
}
