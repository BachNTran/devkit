// The review backlog (WRK-16, WI-0046, SPEC §4.8): work the owner has not looked at since he last marked
// it seen — done or in-review work items, changed modules and changed docs (markdown artifacts) — each with
// links to its docs, facets and files. His "seen" marks are records (LAY-12), never source: they live in
// <workspace>/.devkit/records/seen/<owner>.json, outside git history. Generic: any repo, any module.
import fs from "node:fs";
import path from "node:path";
import type { Built } from "../core/model.ts";
import type { ModuleView, WorkItem } from "../core/types.ts";
import { readJsonFile, safeWrite, withWriteLock, WriteError } from "./files.ts";

export type BacklogKind = "item" | "module" | "doc";
export interface BacklogLinks { modules: string[]; docs: string[]; facets: string[]; files: string[] }
export interface BacklogEntry {
  kind: BacklogKind; id: string; title: string;
  change: "new" | "changed";   // new: never seen; changed: seen, then changed
  seen: string | null;         // when the owner last marked it seen
  changed?: string[];          // module: files (workspace-relative) added, changed or removed since seen
  links: BacklogLinks; link: string;
}
interface Mark { key: string; at: string; files?: Record<string, string> }
export interface SeenFile { devkit: 1; owner: string; items: Record<string, Mark>; modules: Record<string, Mark>; docs: Record<string, Mark> }

const OWNER = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const isDoc = (p: string) => /\.(md|markdown)$/i.test(p);
const inRoot = (m: ModuleView, p: string) => (m.path ? `${m.path}/${p}` : p);
const facetsOf = (m: ModuleView) => m.facets.map((f) => `${m.id}#${f.id}`);
const docsOf = (m: ModuleView) => m.artifacts.filter((a) => isDoc(a.path)).map((a) => inRoot(m, a.path));

export const recordsDir = (built: Built) => path.join(built.root, ".devkit", "records");
function seenFile(built: Built, owner: string): string {
  if (!OWNER.test(owner)) throw new WriteError(`bad owner id '${owner}' (use [a-z0-9._-], up to 64)`);
  return path.join(recordsDir(built), "seen", `${owner}.json`);
}
function loadSeen(built: Built, owner: string): SeenFile {
  const file = seenFile(built, owner);
  const s = readJsonFile<SeenFile>(file, path.relative(built.root, file));
  return { devkit: 1, owner, items: s?.items ?? {}, modules: s?.modules ?? {}, docs: s?.docs ?? {} };
}

/** What makes an item worth a new look: its status and its thread so far. */
const itemKey = (i: WorkItem) => `${i.status}|${(i.thread ?? []).length}|${(i.thread ?? []).at(-1)?.at ?? ""}`;
const reviewable = (i: WorkItem) => i.status === "done" || i.status === "review";
/** A module's key is its hash without its docs: a doc change is its own entry. */
const codeFiles = (m: ModuleView) => Object.fromEntries(m.artifacts.filter((a) => !isDoc(a.path)).map((a) => [inRoot(m, a.path), a.sha256]));
const codeKey = (files: Record<string, string>) => Object.entries(files).map(([p, h]) => `${p}=${h}`).join("\n");

/** Every unseen entry for `owner`: items first, then modules, then docs, each sorted by id. */
export function reviewBacklog(built: Built, owner = "human"): { at: string; owner: string; total: number; entries: BacklogEntry[] } {
  const seen = loadSeen(built, owner);
  const mods = built.model.modules;
  const out: BacklogEntry[] = [];
  const entry = (kind: BacklogKind, id: string, title: string, mark: Mark | undefined, links: BacklogLinks, link: string, changed?: string[]) =>
    out.push({ kind, id, title, change: mark ? "changed" : "new", seen: mark?.at ?? null, ...(changed ? { changed } : {}), links, link });

  for (const i of built.model.work.items.filter(reviewable)) {
    const mark = seen.items[i.id];
    if (mark?.key === itemKey(i)) continue;
    const touched = (i.touches ?? []).map((id) => mods[id]).filter((m): m is ModuleView => !!m);
    const files = [...new Set((i.thread ?? []).flatMap((e) => e.files ?? []))];
    entry("item", i.id, i.title, mark, { modules: touched.map((m) => m.id), docs: touched.flatMap(docsOf), facets: touched.flatMap(facetsOf), files },
      `/api/work/${encodeURIComponent(i.id)}`);
  }
  for (const m of Object.values(mods)) {
    const files = codeFiles(m);
    const mark = seen.modules[m.id];
    if (mark?.key === codeKey(files)) continue;
    const before = mark?.files ?? {};
    const changed = [...new Set([...Object.keys(files), ...Object.keys(before)])].filter((p) => files[p] !== before[p]).sort();
    entry("module", m.id, m.title, mark, { modules: [m.id], docs: docsOf(m), facets: facetsOf(m), files: Object.keys(files) },
      `/api/modules/${encodeURIComponent(m.id)}`, changed);
  }
  for (const m of Object.values(mods)) for (const a of m.artifacts.filter((x) => isDoc(x.path))) {
    const p = inRoot(m, a.path);
    const mark = seen.docs[p];
    if (mark?.key === a.sha256) continue;
    const facets = m.facets.filter((f) => f.nodes.some((n) => n.doc?.path === p)).map((f) => `${m.id}#${f.id}`);
    entry("doc", p, p, mark, { modules: [m.id], docs: [p], facets, files: [] },
      `/api/file?module=${encodeURIComponent(m.id)}&path=${encodeURIComponent(a.path)}`);
  }
  const order: Record<BacklogKind, number> = { item: 0, module: 1, doc: 2 };
  out.sort((a, b) => order[a.kind] - order[b.kind] || a.id.localeCompare(b.id));
  return { at: new Date().toISOString(), owner, total: out.length, entries: out };
}

/** Mark entries seen as they are now (`all`: every entry of the backlog). Unknown ids are an error. */
export function markSeen(built: Built, input: { owner?: string; items?: string[]; modules?: string[]; docs?: string[]; all?: boolean; now?: Date }):
  { owner: string; marked: number } {
  const owner = input.owner ?? "human";
  const file = seenFile(built, owner);
  const at = (input.now ?? new Date()).toISOString();
  const mods = built.model.modules;
  const items = new Map(built.model.work.items.map((i) => [i.id, i]));
  const docs = new Map(Object.values(mods).flatMap((m) => m.artifacts.filter((a) => isDoc(a.path)).map((a) => [inRoot(m, a.path), a.sha256] as const)));
  const pick = { items: input.items ?? [], modules: input.modules ?? [], docs: input.docs ?? [] };
  if (input.all) for (const e of reviewBacklog(built, owner).entries) pick[`${e.kind}s` as keyof typeof pick].push(e.id);
  for (const id of pick.items) if (!items.has(id)) throw new WriteError(`unknown work item '${id}'`);
  for (const id of pick.modules) if (!mods[id]) throw new WriteError(`unknown module '${id}'`);
  for (const p of pick.docs) if (!docs.has(p)) throw new WriteError(`unknown doc '${p}'`);
  return withWriteLock(built.root, () => {
    const s = loadSeen(built, owner);
    for (const id of pick.items) s.items[id] = { key: itemKey(items.get(id)!), at };
    for (const id of pick.modules) { const files = codeFiles(mods[id]!); s.modules[id] = { key: codeKey(files), at, files }; }
    for (const p of pick.docs) s.docs[p] = { key: docs.get(p)!, at };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    safeWrite(recordsDir(built), file, JSON.stringify(s, null, 1));
    return { owner, marked: pick.items.length + pick.modules.length + pick.docs.length };
  });
}
