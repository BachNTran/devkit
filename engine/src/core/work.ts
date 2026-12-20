// Work items & releases (SPEC §4): planned releases only. Every repo's work/ and the workspace's are one
// set (SPEC §4.1): ids are unique workspace-wide and each item and release carries the `repo` it lives in.
import path from "node:path";
import { byId, type Diagnostics } from "./diag.ts";
import { scopeHash } from "./hash.ts";
import type { WorkParsed } from "./loader.ts";
import type { ItemSource, Release, SourceItem, WorkItem } from "./types.ts";

const ACTIVE = new Set(["in_progress", "review", "done"]);

export function validateWork(
  items: WorkParsed<WorkItem>[], releases: WorkParsed<Release>[], moduleIds: Set<string>, diags: Diagnostics,
): { items: WorkItem[]; releases: Release[]; sources: Record<string, SourceItem[]> } {
  const relById = new Map<string, Release>();
  for (const r of releases) {
    if (relById.has(r.data.id)) diags.error("duplicate-release-id", `${r.rel}: release id '${r.data.id}' already used`);
    else relById.set(r.data.id, { ...r.data, repo: r.repo });
    checkFileName(r, diags);
  }
  const itemById = new Map<string, WorkItem>();
  for (const it of items) {
    if (itemById.has(it.data.id)) diags.error("duplicate-work-item-id", `${it.rel}: work item id '${it.data.id}' already used`);
    else itemById.set(it.data.id, { ...it.data, repo: it.repo });
    checkFileName(it, diags);
  }

  for (const r of relById.values()) {
    const list = Array.isArray(r.items) ? r.items : [];
    for (const id of list) {
      if (!itemById.has(id)) diags.error("release-unknown-item", `release ${r.id} lists unknown work item ${id}`);
      else if (itemById.get(id)!.release !== r.id)
        diags.warn("release-item-mismatch", `release ${r.id} lists ${id}, but ${id} says release '${itemById.get(id)!.release ?? "(none)"}'`);
    }
    if (r.status === "released") {
      const open = list.filter((id) => itemById.has(id) && itemById.get(id)!.status !== "done");
      if (open.length) diags.warn("release-items-not-done", `release ${r.id} is released but ${open.join(", ")} not done`);
    }
    if (r.status !== "planning") {
      const now = scopeHash(list);
      if (!r.scope_hash) diags.error("release-scope-changed", `release ${r.id} is '${r.status}' but has no scope_hash (expected ${now})`);
      else if (r.scope_hash !== now) diags.error("release-scope-changed", `release ${r.id}: item list changed since it was locked (scope_hash ${r.scope_hash.slice(0, 15)}…, now ${now.slice(0, 15)}…)`);
    }
  }

  for (const it of itemById.values()) {
    const rel = it.release ? relById.get(it.release) : undefined;
    if (it.release && !rel) diags.error("work-unknown-release", `work item ${it.id}: release '${it.release}' does not exist`);
    if (rel && !(Array.isArray(rel.items) && rel.items.includes(it.id)))
      diags.error("work-item-not-in-release", `work item ${it.id} says release ${rel.id}, but ${rel.id} does not list it`);
    if (ACTIVE.has(it.status) && (!rel || rel.status === "planning"))
      diags.error("work-item-without-locked-release", `work item ${it.id} is '${it.status}' but its release ${rel ? `${rel.id} is still planning` : "is not set"}`);
    for (const m of Array.isArray(it.touches) ? it.touches : [])
      if (!moduleIds.has(m)) diags.error("work-unknown-module", `work item ${it.id} touches unknown module '${m}'`);
  }
  const sorted = [...itemById.values()].sort(byId);
  return { items: sorted, releases: [...relById.values()].sort(byId), sources: sourcesOf(sorted) };
}

/** WRK-20: the key of a source an item was made from: `chat:<agent>#<n>`, `inbox:<id>`, `feedback:<id>`. */
export const sourceKey = (s: ItemSource): string => Object.entries(s).map(([k, v]) => `${k}:${String(v)}`)[0] ?? "";

/** Per source key, the id and status of every item made from it (items in the order given). */
export function sourcesOf(items: WorkItem[]): Record<string, SourceItem[]> {
  const out: Record<string, SourceItem[]> = {};
  for (const it of items)
    for (const s of Array.isArray(it.from) ? it.from : []) {
      const k = s && typeof s === "object" ? sourceKey(s) : "";
      if (k && !(out[k] ??= []).some((x) => x.id === it.id)) out[k]!.push({ id: it.id, status: it.status });
    }
  return out;
}

function checkFileName(p: WorkParsed<{ id: string }>, diags: Diagnostics) {
  const stem = path.basename(p.file).replace(/\.ya?ml$/, "");
  if (stem !== p.data.id) diags.warn("work-file-name", `${p.rel}: file name should be ${p.data.id}.yaml`);
}

/** Open questions = thread entries with kind question and open !== false. */
export function openQuestions(items: WorkItem[]): { item: string; index: number; from: string; at?: string; text: string }[] {
  const out: { item: string; index: number; from: string; at?: string; text: string }[] = [];
  for (const it of items) {
    (Array.isArray(it.thread) ? it.thread : []).forEach((e, index) => {
      if (e && e.kind === "question" && e.open !== false) out.push({ item: it.id, index, from: e.from, at: e.at, text: e.text });
    });
  }
  return out;
}
