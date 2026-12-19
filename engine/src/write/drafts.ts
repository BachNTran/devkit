// Canvas drafts (SPEC §3.2, DIA-9): a human's sketch of edits to an authored facet, kept beside it as
// <facet>.draft.yaml and never merged into the facet by the engine. An agent formalizes it, then discards it.
import { moduleFiles, schemasOf } from "../core/access.ts";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { draftFile } from "../core/loader.ts";
import type { Built } from "../core/model.ts";
import type { FacetDraft } from "../core/types.ts";
import { safeRemove, safeWrite, WriteError, withWriteLock } from "./files.ts";
import { askWork } from "./workfile.ts";

/** Where a facet's draft goes; a derived facet (no file) keeps it in the module's facets/ dir. */
function target(built: Built, moduleId: string, facetId: string): { dir: string; file: string; derived: boolean } {
  const m = moduleFiles(built, moduleId);
  if (!m) throw new WriteError(`unknown module '${moduleId}'`);
  const f = m.facets.find((x) => x.data.id === facetId);
  if (f) return { dir: m.dir, file: draftFile(path.dirname(f.file), facetId), derived: false };
  if (!built.model.modules[moduleId]?.facets.some((x) => x.id === facetId && x.derived)) throw new WriteError(`module ${moduleId} has no facet '${facetId}'`);
  return { dir: m.dir, file: draftFile(path.join(m.dir, "facets"), facetId), derived: true };
}

/** Write the draft; an empty draft (no node or edge ops) deletes the file. Returns null when deleted. */
function putDraftUnlocked(built: Built, moduleId: string, facetId: string, body: unknown, now = new Date()): FacetDraft | null {
  const { dir, file, derived } = target(built, moduleId, facetId);
  const b = (body && typeof body === "object" ? body : {}) as Partial<FacetDraft>;
  const draft: FacetDraft = {
    devkit: 1, facet: facetId, updated: now.toISOString(), by: b.by === "agent" ? "agent" : "human",
    nodes: Array.isArray(b.nodes) ? b.nodes : [], edges: Array.isArray(b.edges) ? b.edges : [],
    ...(Array.isArray(b.marks) && b.marks.length ? { marks: b.marks } : {}),
  };
  if (!draft.nodes!.length && !draft.edges!.length && !draft.marks?.length) { discardDraft(built, moduleId, facetId); return null; }
  // DIA-12: any view takes sketch marks; only an authored facet takes block and link edits (DIA-9)
  if (derived && (draft.nodes!.length || draft.edges!.length)) throw new WriteError(`facet ${moduleId}#${facetId} is derived: only sketch marks can be drafted on it`);
  const problems = schemasOf(built).check("draft", draft);
  if (problems.length) throw new WriteError(`invalid draft: ${problems.join("; ")}`);
  safeWrite(dir, file, YAML.stringify(draft, { lineWidth: 0 }));
  return draft;
}

function discardDraftUnlocked(built: Built, moduleId: string, facetId: string): boolean {
  const { file } = target(built, moduleId, facetId);
  return safeRemove(moduleFiles(built, moduleId)!.dir, file);
}

/**
 * DIA-12: a saved draft is tidied by an agent through a work item. Files one planned item bound to the
 * facet (the first time; later saves find it open and leave it), so the sketch never waits unseen.
 * Returns the item id, or null when the draft is gone.
 */
export function fileDraftWork(built: Built, moduleId: string, facetId: string): string | null {
  const open = built.model.work.items.find((i) => i.status !== "done" && i.place?.module === moduleId && i.place?.facet === facetId && !i.place?.block
    && (i.thread ?? []).some((t) => t.kind === "ask" && typeof t.text === "string" && t.text.startsWith("Tidy the sketch")));
  if (open) return open.id;
  const title = built.model.modules[moduleId]?.facets.find((f) => f.id === facetId)?.title ?? facetId;
  return askWork(built, { module: moduleId, facet: facetId, text: `Tidy the sketch on ${built.model.modules[moduleId]?.title ?? moduleId} · ${title} into the facet and its markdown (DIA-9, DIA-12)` }).item;
}

/** putDraft under the workspace write lock (D-109, WI-0036). */
export function putDraft(built: Built, moduleId: string, facetId: string, body: unknown, now = new Date()): FacetDraft | null {
  return withWriteLock(built.root, () => putDraftUnlocked(built, moduleId, facetId, body, now));
}

/** discardDraft under the workspace write lock (D-109, WI-0036). */
export function discardDraft(built: Built, moduleId: string, facetId: string): boolean {
  return withWriteLock(built.root, () => discardDraftUnlocked(built, moduleId, facetId));
}
