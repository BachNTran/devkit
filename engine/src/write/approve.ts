// Approvals / review marks (SPEC §2.4): bind a human's OK to the current module hash or block (node) hash.
// Stored in <data dir>/reviews.json, outside the modules.
// A new approval replaces an older one with the same scope.
import { moduleFiles } from "../core/access.ts";
import type { Built } from "../core/model.ts";
import { nodeScope } from "../core/traveler.ts";
import type { Approval } from "../core/types.ts";
import { WriteError } from "./files.ts";
import { keepApprovedCopies } from "./diff.ts";
import { dataDir, reviewsFile } from "../core/loader.ts";
import { json, readJsonFile, safeWrite, withWriteLock } from "./files.ts";

/** scope: "module" (default) | "all-nodes" | "facet:<facetId>#<nodeId>" | "<facetId>#<nodeId>" */
export function approve(built: Built, moduleId: string, opts: { scope?: string; by: string; now?: Date }): Approval[] {
  const v = built.model.modules[moduleId];
  const m = moduleFiles(built, moduleId);
  if (!v || !m) throw new WriteError(`unknown module '${moduleId}'`);
  if (!opts.by?.trim()) throw new WriteError("an approval needs `by`");
  const at = (opts.now ?? new Date()).toISOString();
  const scope = opts.scope ?? "module";
  const add: Approval[] = [];
  if (scope === "module") {
    add.push({ scope: "module", hash: v.hash, by: opts.by, at, files: Object.fromEntries(v.artifacts.map((a) => [a.path, a.sha256])) });
    keepApprovedCopies(built.root, m.dir, v.artifacts);
  }
  else if (scope === "all-nodes") {
    for (const f of v.facets.filter((x) => !x.derived)) for (const n of f.nodes) add.push({ scope: nodeScope(f.id, n.id), hash: n.hash, by: opts.by, at });
    if (!add.length) throw new WriteError(`module ${moduleId} has no authored facet nodes`);
  } else {
    const [facetId, nodeId] = scope.replace(/^facet:/, "").split("#");
    const f = v.facets.find((x) => x.id === facetId);
    if (!f) throw new WriteError(`module ${moduleId} has no facet '${facetId}'`);
    if (f.derived) throw new WriteError(`facet '${facetId}' is derived; only authored blocks can be approved`);
    const n = f.nodes.find((x) => x.id === nodeId);
    if (!n) throw new WriteError(`facet '${facetId}' has no node '${nodeId}'`);
    add.push({ scope: nodeScope(f.id, n.id), hash: n.hash, by: opts.by, at });
  }
  const scopes = new Set(add.map((a) => a.scope));
  // Review marks live in the data dir, never in the module folders: marking does not touch the repos.
  // Read fresh under the lock (not the loader's cache), so a concurrent approval is never lost.
  const file = reviewsFile(built.root);
  withWriteLock(built.root, () => {
    const all = { ...(readJsonFile<{ modules?: Record<string, Approval[]> }>(file, "reviews.json")?.modules ?? {}) };
    const mine = all[moduleId] ?? m.traveler?.approvals ?? [];
    all[moduleId] = [...mine.filter((a) => !scopes.has(a.scope)), ...add];
    safeWrite(dataDir(built.root), file, json({ devkit: 1, modules: all }));
  });
  return add;
}

/** Remove an approval (WI-0035, WI-0076). scope: "module" (default) | "all-nodes" | "facet:<facetId>#<nodeId>" | "<facetId>#<nodeId>" */
export function revoke(built: Built, moduleId: string, opts: { scope?: string }): Approval[] {
  const m = moduleFiles(built, moduleId);
  if (!built.model.modules[moduleId] || !m) throw new WriteError(`unknown module '${moduleId}'`);
  const scope = opts.scope ?? "module";
  const hit = (a: Approval): boolean => scope === "all-nodes" ? a.scope.startsWith("facet:")
    : scope === "module" ? a.scope === "module"
    : a.scope === nodeScope(...(scope.replace(/^facet:/, "").split("#") as [string, string]));
  const file = reviewsFile(built.root);
  return withWriteLock(built.root, () => {
    const all = { ...(readJsonFile<{ modules?: Record<string, Approval[]> }>(file, "reviews.json")?.modules ?? {}) };
    const mine = all[moduleId] ?? m.traveler?.approvals ?? [];
    const gone = mine.filter(hit);
    if (!gone.length) throw new WriteError(`module ${moduleId} has no approval with scope '${scope}'`);
    all[moduleId] = mine.filter((a) => !hit(a));
    safeWrite(dataDir(built.root), file, json({ devkit: 1, modules: all }));
    return gone;
  });
}
