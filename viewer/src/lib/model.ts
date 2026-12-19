import type { FacetView, Model, ModuleView, NodeView, Requirement, TestCase, WorkItem, Release } from '../types';

/** Hash-safe slug: lower-case, every char outside [a-z0-9] becomes '-'. */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '-');

/** Hashes the host reserves; a view slug must never be one of these. */
const RESERVED = new Set(['settings', 'sidebar', 'customize', 'upgrade', 'downloads']);
const safeSlug = (s: string) => (RESERVED.has(s) || s.startsWith('comment-') ? 'v-' + s : s);

export interface View { module: string; facet: string }

export interface ModelIndex {
  model: Model;
  root: string;
  viewSlug: (module: string, facet: string) => string;
  fromSlug: (s: string) => View | null;
  path: (module: string) => ModuleView[]; // root .. module
  facet: (module: string, facet: string) => FacetView | undefined;
  resolveView: (module: string, facet?: string) => View | null;
  resolveRef: (ref: string | undefined, fromModule: string) => View | null;
  reqOwner: Map<string, string>; // requirement id -> module id
  testOwner: Map<string, string>;
  verifiers: Map<string, TestCase[]>; // requirement id -> tests that verify it
  providers: Map<string, string>; // "<module>#<iface>" -> module that defines/provides it
  implementers: Map<string, string[]>;
  workItem: (id: string) => WorkItem | undefined;
  release: (id: string) => Release | undefined;
  descendants: (module: string) => number;
}

export function indexModel(model: Model): ModelIndex {
  const root = model.modules[model.workspace.root] ? model.workspace.root
    : Object.values(model.modules).find((m) => !m.parent)?.id ?? Object.keys(model.modules)[0];
  const toSlug = new Map<string, string>();
  const bySlug = new Map<string, View>();
  const key = (m: string, f: string) => m + '\u0000' + f;
  const add = (m: string, f: string) => {
    let s = safeSlug(slug(m) + '--' + slug(f || 'none'));
    if (bySlug.has(s)) {
      let i = 2;
      while (bySlug.has(`${s}-${i}`)) i++;
      s = `${s}-${i}`;
    }
    bySlug.set(s, { module: m, facet: f });
    toSlug.set(key(m, f), s);
  };
  for (const m of Object.values(model.modules)) {
    if (m.facets.length === 0) add(m.id, '');
    for (const f of m.facets) add(m.id, f.id);
  }
  const reqOwner = new Map<string, string>();
  const testOwner = new Map<string, string>();
  const verifiers = new Map<string, TestCase[]>();
  const providers = new Map<string, string>();
  const implementers = new Map<string, string[]>();
  for (const m of Object.values(model.modules)) {
    for (const r of m.requirements ?? []) reqOwner.set(r.id, m.id);
    for (const t of m.tests ?? []) {
      testOwner.set(t.id, m.id);
      for (const v of t.verifies ?? []) {
        const arr = verifiers.get(v) ?? [];
        arr.push(t);
        verifiers.set(v, arr);
      }
    }
    for (const p of m.provides ?? []) providers.set(`${m.id}#${p.id}`, m.id);
    for (const i of m.implements ?? []) {
      const arr = implementers.get(i) ?? [];
      arr.push(m.id);
      implementers.set(i, arr);
    }
  }
  const items = new Map((model.work?.items ?? []).map((w) => [w.id, w]));
  const rels = new Map((model.work?.releases ?? []).map((r) => [r.id, r]));
  const desc = new Map<string, number>();
  const countDesc = (id: string): number => {
    if (desc.has(id)) return desc.get(id)!;
    const m = model.modules[id];
    const n = m ? m.children.reduce((a, c) => a + 1 + countDesc(c), 0) : 0;
    desc.set(id, n);
    return n;
  };

  const resolveView = (module: string, facet?: string): View | null => {
    const m = model.modules[module];
    if (!m) return null;
    const ids = m.facets.map((f) => f.id);
    if (facet && ids.includes(facet)) return { module, facet };
    if (ids.includes(m.defaultFacet)) return { module, facet: m.defaultFacet };
    return { module, facet: ids[0] ?? '' };
  };

  return {
    model,
    root,
    viewSlug: (m, f) => toSlug.get(key(m, f)) ?? safeSlug(slug(m) + '--' + slug(f || 'none')),
    fromSlug: (s) => {
      const v = bySlug.get(s);
      if (v) return v;
      // tolerate a bare module slug
      for (const m of Object.values(model.modules)) if (slug(m.id) === s) return resolveView(m.id);
      return null;
    },
    path: (id) => {
      const out: ModuleView[] = [];
      let cur: ModuleView | undefined = model.modules[id];
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        out.unshift(cur);
        cur = cur.parent ? model.modules[cur.parent] : undefined;
      }
      return out;
    },
    facet: (m, f) => model.modules[m]?.facets.find((x) => x.id === f),
    resolveView,
    resolveRef: (ref, from) => {
      if (!ref) return null;
      const [m, f] = ref.includes('#') ? ref.split('#', 2) : [ref, undefined];
      return resolveView(m || from, f);
    },
    reqOwner,
    testOwner,
    verifiers,
    providers,
    implementers,
    workItem: (id) => items.get(id),
    release: (id) => rels.get(id),
    descendants: countDesc,
  };
}

/** Where a node drills to, if anywhere. */
export function drillTarget(ix: ModelIndex, node: NodeView, fromModule: string): { view: View | null; reason?: string } {
  if (!node.module && !node.facet) return { view: null };
  if (node.facet) {
    const v = ix.resolveRef(node.facet, node.module ?? fromModule);
    if (v) return { view: v };
  }
  if (node.module) {
    const v = ix.resolveView(node.module);
    if (v) {
      if (v.module === fromModule && !node.facet) return { view: null };
      return { view: v };
    }
    return { view: null, reason: `Module “${node.module}” is not in this model.` };
  }
  return { view: null, reason: 'Target facet not found.' };
}

// ---- kind-specific entity resolution (node.data shape is engine-defined; be tolerant) ----
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const stripPrefix = (id: string) => id.replace(/^[a-z]+:/i, '');

export function entityId(node: NodeView): string {
  return str(node.data?.id) ?? stripPrefix(node.id);
}

export function findRequirement(ix: ModelIndex, node: NodeView): (Requirement & { owner?: string }) | undefined {
  const cands = [str(node.data?.id), stripPrefix(node.id), node.label.split(/\s/)[0]].filter(Boolean) as string[];
  for (const c of cands) {
    const owner = ix.reqOwner.get(c);
    if (owner) {
      const r = ix.model.modules[owner].requirements.find((x) => x.id === c)!;
      return { ...r, owner };
    }
  }
  const d = node.data ?? {};
  if (str(d.id) || str(d.title))
    return { id: str(d.id) ?? cands[0] ?? node.id, title: str(d.title) ?? node.label, text: str(d.text), parent: str(d.parent) };
  return undefined;
}

export function findTest(ix: ModelIndex, node: NodeView): (TestCase & { owner?: string }) | undefined {
  const cands = [str(node.data?.id), stripPrefix(node.id), node.label.split(/\s/)[0]].filter(Boolean) as string[];
  for (const c of cands) {
    const owner = ix.testOwner.get(c);
    if (owner) return { ...ix.model.modules[owner].tests.find((x) => x.id === c)!, owner };
  }
  const d = node.data as Partial<TestCase> | undefined;
  if (d && (d.id || d.env)) return { id: d.id ?? node.id, title: d.title ?? node.label, env: d.env ?? '', result: (d.result ?? node.status ?? 'not-run') as TestCase['result'], ...d } as TestCase;
  return undefined;
}

export function findWorkItem(ix: ModelIndex, node: NodeView): WorkItem | undefined {
  const d = node.data as Partial<WorkItem> | undefined;
  const id = (d && typeof d.id === 'string' ? d.id : undefined) ?? stripPrefix(node.id);
  const fromModel = ix.workItem(id) ?? ix.model.work?.items.find((w) => w.title === node.label || node.label.startsWith(w.id));
  if (fromModel) return fromModel;
  if (d && d.id && d.title) return d as WorkItem;
  return undefined;
}

export function findRelease(ix: ModelIndex, node: NodeView): Release | undefined {
  const d = node.data as Partial<Release> | undefined;
  const id = (d && typeof d.id === 'string' ? d.id : undefined) ?? stripPrefix(node.id);
  return ix.release(id) ?? ix.model.work?.releases.find((r) => node.label.startsWith(r.id)) ?? (d?.id ? (d as Release) : undefined);
}

/** Find the node in a facet that represents an entity id (requirement/test/work item...). */
export function findNodeFor(f: FacetView | undefined, id: string): NodeView | undefined {
  if (!f) return undefined;
  return (
    f.nodes.find((n) => n.data?.id === id) ??
    f.nodes.find((n) => n.id === id || stripPrefix(n.id) === id) ??
    f.nodes.find((n) => n.label === id || n.label.startsWith(id + ' '))
  );
}

export const shortHash = (h?: string) => (h ? h.replace(/^sha256:/, '').slice(0, 8) : '');

export function isOpenQuestion(w: WorkItem) {
  return (w.thread ?? []).some((t) => t.kind === 'question' && t.open);
}

/** Modules at or under `id` with files changed since their last approval (the roll-up shown on a parent). */
export function changedUnder(ix: ModelIndex, id: string): { id: string; title: string; files: number }[] {
  const out: { id: string; title: string; files: number }[] = [];
  const walk = (mid: string) => {
    const m = ix.model.modules[mid];
    if (!m) return;
    const n = m.sinceApproval?.changed.length ?? 0;
    if (n) out.push({ id: m.id, title: m.title, files: n });
    m.children.forEach(walk);
  };
  walk(id);
  return out;
}
