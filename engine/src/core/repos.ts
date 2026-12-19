// Repo and work rules (SPEC §1.1, §4.1): fields only a repo's root module may carry, each repo's work dir
// (never hashed), its version manifests and reports, and the merged work items and releases.
import fs from "node:fs";
import path from "node:path";
import type { Diagnostics } from "./diag.ts";
import { isDir, listFiles } from "./discover.ts";
import type { LoadedModule, RepoInfo, WorkParsed } from "./loader.ts";
import type { Reader } from "./parse.ts";
import type { Release, VersionManifest, WorkItem } from "./types.ts";
import { parseVersion } from "./versions.ts";

/** `version:` and `work:` only on a repo's root module; a repo's version must be valid (VER-1). */
export function checkRepoFields(modules: LoadedModule[], diags: Diagnostics): void {
  for (const m of modules) {
    if (m.isRoot) continue;
    const mf = m.manifest;
    if (!m.isRepo) {
      for (const k of ["version", "work"] as const)
        if (mf[k] !== undefined) diags.error("repo-only-field", `'${k}:' is allowed only in a repo's root module.yaml`, m.id);
      continue;
    }
    if (mf.version !== undefined && !parseVersion(mf.version))
      diags.error("version-invalid", `version '${String(mf.version)}' is not MAJOR.MINOR.PATCH with each part 0..65535 (VER-1)`, m.id);
  }
}

/** Each repo's work dir (declared or `<repo>/work`), kept out of every hash, with its versions and reports. */
export function resolveRepoWork(repos: RepoInfo[], modules: LoadedModule[], workDir: string | null, r: Reader, diags: Diagnostics): void {
  for (const info of repos) {
    const mf = info.module ? modules.find((m) => m.id === info.module && m.isRepo)?.manifest : undefined;
    let wd: string | null = null;
    if (typeof mf?.work === "string") {
      if (path.isAbsolute(mf.work) || mf.work.split(/[\\/]/).includes("..")) diags.error("work-outside-repo", `work: '${mf.work}' must be a path inside the repo`, info.module ?? undefined);
      else {
        wd = path.resolve(info.dir, mf.work);
        if (!fs.existsSync(wd)) diags.warn("work-dir-missing", `work: '${mf.work}' does not exist`, info.module ?? undefined);
      }
    } else if (isDir(path.join(info.dir, "work"))) wd = path.join(info.dir, "work");
    if (wd && wd === workDir) wd = null; // the workspace work dir is read once, as the workspace's
    info.workDir = wd;
    if (!wd) continue;
    // a repo's work dir is never part of any module's artifacts or hash (threads change all the time)
    for (const m of modules) if (!m.isRoot && wd.startsWith(m.dir + path.sep)) m.nestedDirs.push(wd);
    info.reports = listFiles(path.join(wd, "reports"), /\.md$/);
    for (const f of listFiles(path.join(wd, "versions"), /\.json$/)) {
      const data = r.read<VersionManifest>(f, "version", info.module ?? undefined);
      if (data && typeof data === "object" && typeof data.version === "string") info.versions.push({ file: f, rel: r.rel(f), data });
    }
  }
}

/** The workspace's work, then each repo's, in repo order (SPEC §4.1). */
export function loadWork(workDirs: { repo: string | null; dir: string | null }[], r: Reader): { items: WorkParsed<WorkItem>[]; releases: WorkParsed<Release>[] } {
  const items: WorkParsed<WorkItem>[] = [];
  const releases: WorkParsed<Release>[] = [];
  for (const { repo, dir } of workDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const [sub, schema, out] of [["items", "workitem", items], ["releases", "release", releases]] as const) {
      for (const f of listFiles(path.join(dir, sub), /\.ya?ml$/)) {
        const data = r.read<WorkItem & Release>(f, schema);
        if (data && typeof data === "object" && typeof data.id === "string") (out as WorkParsed<unknown>[]).push({ file: f, rel: r.rel(f), data, repo, dir });
      }
    }
  }
  return { items, releases };
}
