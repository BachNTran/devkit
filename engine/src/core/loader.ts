// Finds the workspace, discovers modules (directories with module.yaml) and parses
// every Dev Kit file. Read-only. Problems become diagnostics; nothing throws for bad content.
// The stages live beside it: discover.ts (where), parse.ts (what each file says), repos.ts (repo and work
// rules), reviews.ts (the review store). This file holds the shapes and runs the stages in order.
import fs from "node:fs";
import path from "node:path";
import { Diagnostics } from "./diag.ts";
import { discover, MODULE_FILE, ROOT_ID, WORKSPACE_FILE } from "./discover.ts";
import { foundationPath, loadFacets, loadModule, Reader } from "./parse.ts";
import { checkRepoFields, loadWork, resolveRepoWork } from "./repos.ts";
import { readReviews } from "./reviews.ts";
import { BUNDLED_SCHEMA_DIR, SchemaValidator } from "./schema.ts";
import type { Defaults } from "./settings.ts";
import type { FacetDraft, FeedbackFile, FacetFile, LayoutFile, LockFile, ModuleManifest, Release, Requirement, TestCase, TravelerFile, VersionManifest, WorkItem, WorkspaceFile } from "./types.ts";

// kept here so importers of the loader keep working
export { discover, findWorkspaceRoot, isDir, listFiles, MODULE_FILE, ROOT_ID, toPosix, WORKSPACE_FILE } from "./discover.ts";
export { Reader } from "./parse.ts";
export { dataDir, draftFile, feedbackFile, readReviews, reviewsFile } from "./reviews.ts";

export interface Parsed<T> { file: string; rel: string; data: T }
/** A work file plus where it came from: `repo` null = the workspace work dir; `dir` = that work dir (SPEC §4.1). */
export interface WorkParsed<T> extends Parsed<T> { repo: string | null; dir: string }

/** A repo of the workspace file, with its repo module, work dir and version manifests (SPEC §1.1, §4.1). */
export interface RepoInfo {
  id: string; path: string; summary?: string; url?: string;
  dir: string;                 // absolute
  module: string | null;       // id of the module at the repo root (null if it has none)
  workDir: string | null;      // absolute; declared `work:` in the repo module.yaml, else `<repo>/work` if present
  versions: Parsed<VersionManifest>[];
  reports: string[];           // absolute paths of <work>/reports/*.md (SPEC §4.4)
}

export interface LoadedModule {
  id: string;
  dir: string;                 // absolute
  path: string;                // posix, relative to workspace root ("" for root)
  repo: string | null;
  parent: string | null;      // as discovered; the model resolves dropped duplicates (model.ts indexModules)
  isRoot: boolean;
  isRepo: boolean;             // the module at a repo root (may carry `version:` and `work:`)
  manifestFile: string;        // absolute path of module.yaml (devkit.workspace.yaml for root)
  manifest: ModuleManifest;
  nestedDirs: string[];        // absolute dirs of all modules strictly inside this one, and of work dirs inside it
  requirements: (Requirement & { from: string })[];   // from = file it was declared in
  tests: (TestCase & { from: string })[];
  facets: (Parsed<FacetFile> & { stem: string; layout?: LayoutFile; draft?: FacetDraft })[];
  /** `feedback.yaml` in the module dir (SPEC §2.5); never hashed. */
  feedback?: FeedbackFile;
  lock?: LockFile;
  traveler?: TravelerFile;
  /** Review marks (approvals) for this module, from the data dir; older marks inside traveler.json still count. */
  marks: TravelerFile;
}

export interface LoadedWorkspace {
  root: string;
  file: WorkspaceFile;
  modules: LoadedModule[];     // root first, then discovery order (repo order, depth-first, sorted names)
  workDir: string | null;      // the workspace work dir (director-level items)
  repos: RepoInfo[];
  items: WorkParsed<WorkItem>[];     // workspace work first, then each repo's, in repo order
  releases: WorkParsed<Release>[];
  schemaSource: string;
  settings: Defaults;          // rule setting defaults: <foundation>/settings.yaml, else the bundled copy (SPEC §2.7)
}

export function loadWorkspace(rootDir: string, diags = new Diagnostics()): LoadedWorkspace {
  const root = path.resolve(rootDir);
  const wsPath = path.join(root, WORKSPACE_FILE);
  const schemas = SchemaValidator.forWorkspace(root, foundationPath(wsPath));
  const r = new Reader(root, diags, schemas);
  for (const p of schemas.problems)
    diags.error("schema-unusable", p.file ? `${p.file}: ${p.message}` : p.message);
  const raw = fs.existsSync(wsPath) ? r.read<WorkspaceFile>(wsPath, "workspace") : undefined;
  if (!raw) diags.error("workspace", `${WORKSPACE_FILE} missing or unreadable in ${root}`);
  const file: WorkspaceFile = {
    devkit: 1, name: String(raw?.name ?? path.basename(root)), title: raw?.title, summary: raw?.summary,
    repos: Array.isArray(raw?.repos) ? raw!.repos.filter((x) => x && typeof x.id === "string" && typeof x.path === "string") : [],
    work: raw?.work, facets: raw?.facets, foundation: raw?.foundation,
    ...(raw?.envs && typeof raw.envs === "object" ? { envs: raw.envs } : {}),
    ...(Array.isArray(raw?.entries) ? { entries: raw!.entries } : {}),
  };

  // --- root module (synthesized from the workspace file) ---
  const rootFacetsDir = file.facets ?? "facets";
  const rootModule: LoadedModule = {
    id: ROOT_ID, dir: root, path: "", repo: null, parent: null, isRoot: true, isRepo: false,
    manifestFile: wsPath,
    manifest: {
      devkit: 1, id: ROOT_ID, title: file.title ?? file.name, kind: "workspace", layer: "workspace" as never,
      summary: file.summary ?? "", artifacts: { facets: [`${rootFacetsDir}/*`] }, ...(file.entries ? { entries: file.entries } : {}),
    },
    nestedDirs: [], requirements: [], tests: [], facets: [], marks: { devkit: 1, module: ROOT_ID, approvals: readReviews(root)[ROOT_ID] ?? [] },
  };
  loadFacets(r, rootModule, path.join(root, rootFacetsDir));
  const modules: LoadedModule[] = [rootModule];

  // --- repos and nested modules ---
  const repos: RepoInfo[] = [];
  for (const repo of file.repos) {
    const repoDir = path.resolve(root, repo.path);
    const info: RepoInfo = { id: repo.id, path: repo.path, ...(repo.summary ? { summary: repo.summary } : {}),
      ...(typeof repo.url === "string" ? { url: repo.url } : {}), dir: repoDir, module: null, workDir: null, versions: [], reports: [] };
    repos.push(info);
    if (!fs.existsSync(path.join(repoDir, MODULE_FILE))) {
      diags.error("repo-missing-module", `repo '${repo.id}' (${repo.path}) has no ${MODULE_FILE}`);
      continue;
    }
    const found: { dir: string; parentDir: string | null }[] = [];
    discover(repoDir, null, found);
    const idByDir = new Map<string, string>();
    for (const { dir, parentDir } of found) {
      const m = loadModule(r, dir, repo.id);
      if (!m) continue;
      if (dir === repoDir) { m.isRepo = true; info.module = m.id; }
      m.parent = parentDir === null ? ROOT_ID : idByDir.get(parentDir) ?? ROOT_ID;
      idByDir.set(dir, m.id);
      modules.push(m);
    }
  }
  // nestedDirs: every module dir strictly inside another module's dir (root excluded: its artifacts are explicit)
  for (const m of modules) {
    if (m.isRoot) { m.nestedDirs = modules.filter((x) => !x.isRoot).map((x) => x.dir); continue; }
    m.nestedDirs = modules.filter((x) => !x.isRoot && x !== m && x.dir.startsWith(m.dir + path.sep)).map((x) => x.dir);
  }

  // --- repo rules, repo work dirs and version manifests (SPEC §1.1, §4.1) ---
  const workDir = file.work ? path.resolve(root, file.work) : null;
  checkRepoFields(modules, diags);
  resolveRepoWork(repos, modules, workDir, r, diags);

  // --- work: the workspace's, then each repo's (SPEC §4.1) ---
  const { items, releases } = loadWork([{ repo: null, dir: workDir }, ...repos.map((x) => ({ repo: x.id, dir: x.workDir }))], r);
  // --- rule setting defaults (SPEC §2.7, LAY-13) ---
  const settingsFile = [path.join(path.resolve(root, foundationPath(wsPath)), "settings.yaml"), path.join(BUNDLED_SCHEMA_DIR, "settings.yaml")]
    .find((f) => fs.existsSync(f));
  const data = settingsFile ? r.read<NonNullable<Defaults>["data"]>(settingsFile, "settings") : undefined;
  const settings: Defaults = settingsFile && data ? { file: settingsFile, data } : null;
  return { root, file, modules, workDir, repos, items, releases, schemaSource: schemas.source, settings };
}
