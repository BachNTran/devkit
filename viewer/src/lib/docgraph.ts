// WI-0075, DOC-16: the local graph of a doc — its module's parent, layer, the modules it uses and that use it
// (lib/related), the docs it links to and that link to it (markdown links in the text the model holds) and its
// siblings in the docs tree. Capped so it stays readable at about 280x200 px.
import type { ModelIndex } from './model';
import { related } from './related';
import { moduleOrigin, type Origin } from './origin';
import { layerColor } from './theme';
import type { DocsLeaf, DocsNode } from '../types';

export interface GNode {
  id: string; label: string; kind: 'centre' | 'parent' | 'layer' | 'uses' | 'usedBy' | 'links' | 'linkedBy' | 'sibling';
  open?: { doc: string } | { module: string };   // none: not clickable
  origin?: Origin; color?: string;
}
export const MAX_NODES = 12;

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
function resolve(from: string, target: string): string {
  const out: string[] = [];
  for (const s of (target.startsWith('/') ? target.slice(1) : dirOf(from) + target).split('/')) {
    if (s === '..') out.pop(); else if (s && s !== '.') out.push(s);
  }
  return out.join('/');
}
/** Workspace paths of the docs a markdown text links to (relative links only). */
export function linkTargets(from: string, md: string): string[] {
  const out = new Set<string>();
  for (const m of md.matchAll(/\[[^\]]*\]\(\s*<?([^)\s>#]+)(?:#[^)]*)?>?[^)]*\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(m[1])) continue;
    try { out.add(resolve(from, decodeURI(m[1]))); } catch { /* bad escape: not a link we can follow */ }
  }
  return [...out];
}

const textOf = (ix: ModelIndex, l: DocsLeaf) => { const m = ix.model.modules[l.module]; return l.markdown ?? m?.readme ?? m?.description ?? ''; };
function groupMates(nodes: DocsNode[], path: string): DocsLeaf[] | null {
  for (const n of nodes) {
    if (n.kind === 'doc') continue;
    if (n.children.some((c) => c.kind === 'doc' && c.path === path)) return n.children.filter((c): c is DocsLeaf => c.kind === 'doc');
    const sub = groupMates(n.children, path);
    if (sub) return sub;
  }
  return null;
}
const flat = (nodes: DocsNode[]): DocsLeaf[] => nodes.flatMap((n) => (n.kind === 'doc' ? [n] : flat(n.children)));

/** The graph around `leaf` (when the module has a doc in the tree) and its module `modId`. */
export function docGraph(ix: ModelIndex, modId: string, leaf?: DocsLeaf): GNode[] {
  const mods = ix.model.modules, me = mods[modId], docs = ix.model.docs ?? [];
  const all = flat(docs), byPath = new Map(all.map((l) => [l.path, l]));
  const nodes: GNode[] = [];
  const seen = new Set<string>();
  const add = (n: GNode) => { if (!seen.has(n.id) && nodes.length < MAX_NODES) { seen.add(n.id); nodes.push(n); } };
  const mod = (id: string, kind: GNode['kind'], label?: string) => {
    const m = mods[id]; if (!m) return;
    const rd = m.readmeFile ? (m.path ? `${m.path}/` : '') + m.readmeFile : '';
    add({ id: `m:${id}`, label: label ?? m.title, kind, open: byPath.has(rd) ? { doc: rd } : { module: id }, origin: moduleOrigin(ix, id) });
  };
  const doc = (l: DocsLeaf, kind: GNode['kind']) => add({ id: `d:${l.path}`, label: l.title, kind, open: { doc: l.path }, origin: moduleOrigin(ix, l.module) });

  add({ id: leaf ? `d:${leaf.path}` : `m:${modId}`, label: leaf?.title ?? me?.title ?? modId, kind: 'centre', origin: moduleOrigin(ix, modId) });
  if (me?.parent) mod(me.parent, 'parent');
  if (me && me.layer !== 'workspace') add({ id: `l:${me.layer}`, label: me.layer, kind: 'layer', color: layerColor(me.layer) });
  const r = me && related(ix, modId);
  // spread the cap: two of each kind first, the rest after
  const take = <T,>(items: T[], n: number, f: (x: T) => void) => items.slice(0, n).forEach(f);
  if (r) { take(r.uses, 2, (x) => mod(x.m.id, 'uses')); take(r.usedBy, 2, (x) => mod(x.m.id, 'usedBy')); }
  if (leaf) {
    const out = linkTargets(leaf.path, textOf(ix, leaf)).map((p) => byPath.get(p)).filter((l): l is DocsLeaf => !!l && l.path !== leaf.path);
    const inn = all.filter((l) => l.path !== leaf.path && linkTargets(l.path, textOf(ix, l)).includes(leaf.path));
    const mates = (groupMates(docs, leaf.path) ?? []).filter((l) => l.path !== leaf.path);
    take(out, 2, (l) => doc(l, 'links')); take(inn, 2, (l) => doc(l, 'linkedBy')); take(mates, 2, (l) => doc(l, 'sibling'));
    // room left: more of each, in the same order
    take(r?.uses.slice(2) ?? [], 9, (x) => mod(x.m.id, 'uses')); take(r?.usedBy.slice(2) ?? [], 9, (x) => mod(x.m.id, 'usedBy'));
    take(out.slice(2), 9, (l) => doc(l, 'links')); take(inn.slice(2), 9, (l) => doc(l, 'linkedBy')); take(mates.slice(2), 9, (l) => doc(l, 'sibling'));
  }
  return nodes;
}
