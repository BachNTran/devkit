// "What changed since I approved this?" - file copies kept at approval time and the diff against them.
// Copies live in <data dir>/approved/<sha256> (content-addressed, outside the modules, not part of any hash).
import { moduleFiles } from "../core/access.ts";
import fs from "node:fs";
import path from "node:path";
import { createTwoFilesPatch } from "diff";
import { dataDir } from "../core/loader.ts";
import type { Built } from "../core/model.ts";
import { moduleApproval } from "../core/traveler.ts";
import { safeCopy, WriteError } from "./files.ts";

const MAX = 400_000; // bytes; larger files are listed but not diffed
const storeDir = (root: string) => path.join(dataDir(root), "approved");
const blob = (root: string, sha: string) => path.join(storeDir(root), sha.replace(/[^A-Za-z0-9]/g, "_"));

export function keepApprovedCopies(root: string, moduleDir: string, artifacts: { path: string; sha256: string }[]): void {
  fs.mkdirSync(storeDir(root), { recursive: true });
  for (const a of artifacts) {
    const to = blob(root, a.sha256);
    if (fs.existsSync(to)) continue;
    try { safeCopy(storeDir(root), path.join(moduleDir, a.path), to); } catch { /* unreadable: the file is still listed, just not diffable */ }
  }
}

export interface FileDiff { module: string; path: string; change: "added" | "modified" | "removed" | "same"; patch: string | null; note?: string }

const text = (file: string): string | null => {
  try {
    const b = fs.readFileSync(file);
    return b.length > MAX || b.includes(0) ? null : b.toString("utf8");
  } catch { return null; }
};

/** Unified diff of one artifact: the approved copy against the file as it is now. */
export function diffSinceApproval(built: Built, moduleId: string, rel: string): FileDiff {
  const m = moduleFiles(built, moduleId);
  const v = built.model.modules[moduleId];
  if (!m || !v) throw new WriteError(`unknown module '${moduleId}'`);
  const a = moduleApproval(m.marks);
  if (!a?.files) throw new WriteError(`module ${moduleId} has no approval to compare with`);
  const was = a.files[rel];
  const now = v.artifacts.find((x) => x.path === rel);
  if (was === undefined && !now) throw new WriteError(`module ${moduleId} has no file '${rel}'`);
  const change: FileDiff["change"] = was === undefined ? "added" : !now ? "removed" : was === now.sha256 ? "same" : "modified";
  const out: FileDiff = { module: moduleId, path: rel, change, patch: null };
  if (change === "same") return { ...out, patch: "" };
  const before = was === undefined ? "" : fs.existsSync(blob(built.root, was)) ? text(blob(built.root, was)) : undefined;
  const after = now ? text(path.join(m.dir, rel)) : "";
  if (before === undefined) return { ...out, note: "No saved copy of the approved version on this machine." };
  if (before === null || after === null) return { ...out, note: "Too large or not text; not shown." };
  return { ...out, patch: createTwoFilesPatch(rel, rel, before, after, "approved", "now", { context: 3 }) };
}
