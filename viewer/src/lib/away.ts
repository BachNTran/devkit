// Change digest since last visit (WI-0013, WRK-11): what changed since the owner last looked. The viewer keeps a
// small fingerprint of the model in browser storage when the owner marks the digest seen; on the next
// visit the difference is the digest. No timestamps needed, so it works for static and live builds.
import type { Model } from '../types';
import { safeStorage } from './hooks';

export interface Snapshot {
  at: string;
  modules: Record<string, string>;                 // id -> hash
  readmes: Record<string, string>;                 // id -> hash of README text
  nodes: Record<string, string>;                   // "module|facet|node" -> node hash (authored facets)
  items: Record<string, { s: string; n: number }>; // work item -> status, thread length
  feedback: Record<string, string>;                // feedback id -> status
}

export type AwayKind = 'module' | 'doc' | 'blocks' | 'item' | 'question' | 'report' | 'feedback';
export interface AwayLine {
  key: string; kind: AwayKind; text: string; sub?: string; files?: string[];
  go: { module: string; facet?: string; select?: string } | { item: string };
}

const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
};

export function snapshot(m: Model): Snapshot {
  const out: Snapshot = { at: new Date().toISOString(), modules: {}, readmes: {}, nodes: {}, items: {}, feedback: {} };
  for (const mod of Object.values(m.modules)) {
    out.modules[mod.id] = mod.hash;
    if (mod.readme) out.readmes[mod.id] = fnv(mod.readme);
    for (const f of mod.facets) if (!f.derived) for (const n of f.nodes) out.nodes[`${mod.id}|${f.id}|${n.id}`] = n.hash;
  }
  for (const i of m.work.items) out.items[i.id] = { s: i.status, n: (i.thread ?? []).length };
  for (const f of m.feedback ?? []) out.feedback[f.id] = f.status;
  return out;
}

const label = (s: string) => s.replace(/_/g, ' ');

export function digest(prev: Snapshot, m: Model): AwayLine[] {
  const out: AwayLine[] = [];
  for (const mod of Object.values(m.modules)) {
    if (!(mod.id in prev.modules)) { out.push({ key: `m:${mod.id}`, kind: 'module', text: `New module: ${mod.title}`, sub: mod.id, go: { module: mod.id } }); continue; }
    if (mod.readme && prev.readmes[mod.id] !== fnv(mod.readme))
      out.push({ key: `d:${mod.id}`, kind: 'doc', text: `${prev.readmes[mod.id] ? 'README changed' : 'New README'}: ${mod.title}`, sub: `${mod.path ? `${mod.path}/` : ''}${mod.readmeFile ?? 'README.md'}`, go: { module: mod.id } });
    for (const f of mod.facets) {
      if (f.derived) continue;
      const pre = `${mod.id}|${f.id}|`;
      const had = Object.keys(prev.nodes).filter((k) => k.startsWith(pre));
      const changed = f.nodes.filter((n) => prev.nodes[pre + n.id] !== undefined && prev.nodes[pre + n.id] !== n.hash);
      const added = f.nodes.filter((n) => prev.nodes[pre + n.id] === undefined && had.length > 0);
      const removed = had.filter((k) => !f.nodes.some((n) => pre + n.id === k)).length;
      const parts = [changed.length && `${changed.length} changed`, added.length && `${added.length} new`, removed && `${removed} removed`].filter(Boolean);
      if (parts.length)
        out.push({ key: `b:${mod.id}|${f.id}`, kind: 'blocks', text: `Blocks ${parts.join(', ')}: ${mod.title} · ${f.title}`, sub: [...changed, ...added].slice(0, 4).map((n) => n.label).join(' · '),
          go: { module: mod.id, facet: f.id, select: (changed[0] ?? added[0])?.id } });
    }
  }
  for (const i of m.work.items) {
    const p = prev.items[i.id];
    if (!p) out.push({ key: `i:${i.id}`, kind: 'item', text: `New item ${i.id}: ${i.title}`, sub: i.place ? `asked on ${i.place.module}${i.place.block ? ` · ${i.place.block}` : ''}` : i.topic, go: { item: i.id } });
    else if (p.s !== i.status) out.push({ key: `s:${i.id}`, kind: 'item', text: `${i.id} ${label(p.s)} → ${label(i.status)}`, sub: i.title, go: { item: i.id } });
    (i.thread ?? []).slice(p?.n ?? 0).forEach((e, k) => {
      const at = (p?.n ?? 0) + k;
      if (e.kind === 'question' && e.open) out.push({ key: `q:${i.id}:${at}`, kind: 'question', text: `Question on ${i.id}: ${e.text}`, sub: `${e.from} · ${i.title}`, go: { item: i.id } });
      else if (e.kind === 'report') out.push({ key: `r:${i.id}:${at}`, kind: 'report', text: `Report on ${i.id}: ${e.text}`, sub: e.from, files: e.files, go: { item: i.id } });
    });
  }
  for (const f of m.feedback ?? []) {
    const p = prev.feedback[f.id];
    const where = { module: f.module, facet: f.facet, select: f.block };
    if (!p) out.push({ key: `f:${f.id}`, kind: 'feedback', text: `New feedback: ${f.text}`, sub: `${f.module}${f.block ? ` · ${f.block}` : ''}`, go: where });
    else if (p !== f.status && f.status === 'resolved') out.push({ key: `f:${f.id}`, kind: 'feedback', text: `Feedback resolved: ${f.text}`, sub: f.resolution, go: where });
  }
  return out;
}

const key = (m: Model) => `devkit.away.v1:${m.workspace.name}`;
export function loadSnapshot(m: Model): Snapshot | null {
  try {
    const raw = safeStorage()?.getItem(key(m));
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  } catch {
    return null;
  }
}
export function saveSnapshot(m: Model) {
  try {
    safeStorage()?.setItem(key(m), JSON.stringify(snapshot(m)));
  } catch {
    /* blocked storage: the digest just cannot remember */
  }
}
