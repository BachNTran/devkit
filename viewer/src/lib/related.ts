// WI-0066: where a module sits and what it is wired to — its parent chain, its siblings, the modules it uses
// (the owners of the interfaces it requires or implements) and the modules that use it (they require an interface
// it provides, or one it implements).
import type { ModelIndex } from './model';
import type { ModuleView } from '../types';

const owner = (ref: string) => ref.split('#')[0];

export interface Related {
  chain: ModuleView[];         // root .. parent (not the module itself)
  siblings: ModuleView[];      // the parent's children, the module included, in order
  uses: { m: ModuleView; via: string }[];
  usedBy: { m: ModuleView; via: string }[];
}

export function related(ix: ModelIndex, id: string): Related | null {
  const mods = ix.model.modules;
  const me = mods[id];
  if (!me) return null;
  const chain = ix.path(id).slice(0, -1);
  const parent = me.parent ? mods[me.parent] : undefined;
  const siblings = (parent?.children ?? []).map((c) => mods[c]).filter(Boolean) as ModuleView[];

  const uses = new Map<string, string>();
  for (const r of me.requires) if (owner(r.interface) !== id && mods[owner(r.interface)]) uses.set(owner(r.interface), `requires ${r.interface.split('#')[1] ?? r.interface}`);
  for (const i of me.implements) if (owner(i) !== id && mods[owner(i)] && !uses.has(owner(i))) uses.set(owner(i), `implements ${i.split('#')[1] ?? i}`);

  const mine = new Set([...me.provides.map((p) => `${id}#${p.id}`), ...me.implements]);
  const usedBy = new Map<string, string>();
  for (const m of Object.values(mods)) {
    if (m.id === id) continue;
    const r = m.requires.find((x) => mine.has(x.interface));
    if (r) usedBy.set(m.id, `requires ${r.interface.split('#')[1] ?? r.interface}`);
  }
  const list = (x: Map<string, string>) => [...x].map(([k, via]) => ({ m: mods[k], via })).sort((a, b) => a.m.title.localeCompare(b.m.title));
  return { chain, siblings, uses: list(uses), usedBy: list(usedBy) };
}

/** Sibling `d` steps away (wrapping), or undefined without siblings. */
export function sibling(ix: ModelIndex, id: string, d: 1 | -1): string | undefined {
  const r = related(ix, id);
  if (!r || r.siblings.length < 2) return undefined;
  const i = r.siblings.findIndex((s) => s.id === id);
  return r.siblings[(i + d + r.siblings.length) % r.siblings.length].id;
}
