// Record and bump a repo's version (SPEC §1.1, VER-1..5, REV-3): writes `version:` into the repo's
// module.yaml (comments kept), then a version manifest with the hash of every module in the repo.
import { moduleFiles, reposOf } from "../core/access.ts";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { buildWorkspace, type Built } from "../core/model.ts";
import type { VersionManifest } from "../core/types.ts";
import { bumpVersion, parseVersion, type BumpPart } from "../core/versions.ts";
import { json, safeWrite, WriteError, withWriteLock } from "./files.ts";

/** Where a repo's version manifests go: `<repo work dir>/versions/`, default `<repo>/work/versions/`. */
export function versionsDir(built: Built, repoId: string): string {
  const r = findRepo(built, repoId);
  return path.join(r.workDir ?? path.join(r.dir, "work"), "versions");
}

export function findRepo(built: Built, idOrModule: string) {
  const r = reposOf(built).find((x) => x.id === idOrModule || (x.module !== null && x.module === idOrModule));
  if (!r) throw new WriteError(`unknown repo '${idOrModule}' (repos: ${reposOf(built).map((x) => x.id).join(", ")})`);
  if (!r.module) throw new WriteError(`repo '${r.id}' has no module.yaml`);
  return r;
}

/** Hash of every module in the repo, from a fresh build (REV-3). */
export function repoModuleHashes(built: Built, repoId: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of Object.values(built.model.modules).sort((a, b) => (a.id < b.id ? -1 : 1)))
    if (m.repo === repoId) out[m.id] = m.hash;
  return out;
}

export interface VersionResult { repo: string; previous?: string; version: string; manifest: string }

/**
 * `bump` (patch|minor|major) or `set` (an explicit MAJOR.MINOR.PATCH, e.g. the starting point).
 * A bump refuses to overwrite an existing manifest; `set` to the current version re-records it.
 */
function recordVersionUnlocked(built: Built, repoId: string, change: { bump: BumpPart } | { set: string }, opts: { by?: string; now?: Date } = {}): VersionResult {
  const repo = findRepo(built, repoId);
  const mod = moduleFiles(built, repo.module!)!;
  const current = mod.manifest.version;
  let next: string;
  if ("bump" in change) {
    if (!["patch", "minor", "major"].includes(change.bump)) throw new WriteError(`bump must be patch, minor or major, not '${change.bump}'`);
    if (current === undefined) throw new WriteError(`repo '${repo.id}' has no version yet (run: devkit version ${repo.id} set 0.1.0)`);
    if (!parseVersion(current)) throw new WriteError(`repo '${repo.id}' has an invalid version '${String(current)}'`);
    try { next = bumpVersion(current, change.bump); } catch (e) { throw new WriteError((e as Error).message); }
  } else {
    if (!parseVersion(change.set)) throw new WriteError(`'${change.set}' is not MAJOR.MINOR.PATCH with each part 0..65535 (VER-1)`);
    next = change.set;
  }
  const dir = versionsDir(built, repo.id);
  const file = path.join(dir, `${next}.json`);
  if ("bump" in change && fs.existsSync(file)) throw new WriteError(`${path.relative(built.root, file)} already exists`);

  if (current !== next) {
    const doc = YAML.parseDocument(fs.readFileSync(mod.manifestFile, "utf8"));
    if (!doc.has("version") && YAML.isMap(doc.contents)) {
      // a new version: goes right after kind: (where a reader looks for it), else at the end
      const items = doc.contents.items;
      const at = items.findIndex((p) => YAML.isScalar(p.key) && p.key.value === "kind");
      items.splice(at < 0 ? items.length : at + 1, 0, doc.createPair("version", next));
    } else doc.set("version", next);
    safeWrite(repo.dir, mod.manifestFile, doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
  }
  const after = buildWorkspace(built.root); // hashes include the new module.yaml
  const manifest: VersionManifest = {
    devkit: 1, repo: repo.id, version: next,
    ...(current !== undefined && current !== next ? { previous: String(current) } : {}),
    at: (opts.now ?? new Date()).toISOString(), ...(opts.by ? { by: opts.by } : {}),
    modules: repoModuleHashes(after, repo.id),
  };
  safeWrite(repo.dir, file, json(manifest));
  return { repo: repo.id, ...(manifest.previous ? { previous: manifest.previous } : {}), version: next, manifest: path.relative(built.root, file) };
}

/** Modules whose hash differs from the manifest of the current version (added, changed or removed). */
export function changedSinceVersion(built: Built, repoId: string): { version?: string; recorded: boolean; changed: string[] } {
  const repo = findRepo(built, repoId);
  const version = moduleFiles(built, repo.module!)!.manifest.version;
  const rec = repo.versions.find((v) => v.data.version === version);
  if (!version || !rec) return { version, recorded: false, changed: [] };
  const now = repoModuleHashes(built, repo.id);
  const ids = new Set([...Object.keys(now), ...Object.keys(rec.data.modules ?? {})]);
  return { version, recorded: true, changed: [...ids].filter((id) => now[id] !== rec.data.modules?.[id]).sort() };
}

/** recordVersion under the workspace write lock (D-109, WI-0036). */
export function recordVersion(built: Built, repoId: string, change: { bump: BumpPart } | { set: string }, opts: { by?: string; now?: Date } = {}): VersionResult {
  return withWriteLock(built.root, () => recordVersionUnlocked(built, repoId, change, opts));
}
