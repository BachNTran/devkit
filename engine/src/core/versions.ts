// Repo versions (SPEC §1.1, VER-1..5): MAJOR.MINOR.PATCH, each a u16. Pure helpers; writing is write/version.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import type { Diagnostics } from "./diag.ts";
import { toPosix, type LoadedWorkspace } from "./loader.ts";
import type { DevkitView, RepoView } from "./types.ts";

/** The dev kit this engine is part of: <devkit>/engine/src/core -> <devkit>. */
export const ENGINE_DEVKIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export type Version = [number, number, number];
export type BumpPart = "patch" | "minor" | "major";

const U16 = 65535;

/** Parse "MAJOR.MINOR.PATCH" (no leading zeros, each 0..65535); undefined if malformed. */
export function parseVersion(v: unknown): Version | undefined {
  if (typeof v !== "string") return undefined;
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v);
  if (!m) return undefined;
  const out = [Number(m[1]), Number(m[2]), Number(m[3])] as Version;
  return out.every((n) => n <= U16) ? out : undefined;
}

export const formatVersion = (v: Version): string => v.join(".");

export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return a < b ? -1 : a > b ? 1 : 0;
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** VER-2..4: patch +1; minor +1 and patch 0; major +1 and minor, patch 0. Throws past 65535 (VER-1). */
export function bumpVersion(v: string, part: BumpPart): string {
  const p = parseVersion(v);
  if (!p) throw new RangeError(`'${v}' is not a valid version`);
  const [ma, mi, pa] = p;
  const next: Version = part === "major" ? [ma + 1, 0, 0] : part === "minor" ? [ma, mi + 1, 0] : [ma, mi, pa + 1];
  if (next.some((n) => n > U16)) throw new RangeError(`bumping ${part} of ${v} passes 65535 (VER-1)`);
  return formatVersion(next);
}

/** The model's `workspace.repos` (SPEC §5), with checks on the version manifests (SPEC §1.1). */
export function repoViews(loaded: LoadedWorkspace, diags: Diagnostics, hashes?: Map<string, string>): RepoView[] {
  return loaded.repos.map((r) => {
    const mod = r.module ? loaded.modules.find((m) => m.id === r.module && m.isRepo) : undefined;
    const version = mod && parseVersion(mod.manifest.version) ? mod.manifest.version : undefined;
    const versions: string[] = [];
    for (const v of r.versions) {
      const stem = path.basename(v.file).replace(/\.json$/, "");
      if (stem !== v.data.version) diags.warn("version-manifest-name", `${v.rel}: file name should be ${v.data.version}.json`, r.module ?? undefined);
      if (v.data.repo !== r.id) diags.warn("version-manifest-repo", `${v.rel}: says repo '${v.data.repo}', but it is in repo '${r.id}'`, r.module ?? undefined);
      versions.push(v.data.version);
    }
    versions.sort(compareVersions);
    if (version && !versions.includes(version))
      diags.info("version-manifest-missing", `version ${version} has no manifest (run: devkit version ${r.id} set ${version})`, r.module ?? undefined);
    // VER-2: a change to any module of the repo needs a PATCH bump before it is committed
    let changed: string[] | undefined;
    const rec = version ? r.versions.find((v) => v.data.version === version) : undefined;
    if (rec && hashes) {
      const now = new Map(loaded.modules.filter((m) => m.repo === r.id && hashes.has(m.id)).map((m) => [m.id, hashes.get(m.id)!]));
      const was = rec.data.modules ?? {};
      changed = [...new Set([...now.keys(), ...Object.keys(was)])].filter((id) => now.get(id) !== was[id]).sort();
      if (changed.length)
        diags.warn("version-not-bumped", `${changed.length} module(s) changed since version ${version} (${changed.slice(0, 5).join(", ")}${changed.length > 5 ? ", …" : ""}); bump PATCH (run: devkit version ${r.id} bump patch, VER-2)`, r.module ?? undefined);
    }
    return {
      id: r.id, path: r.path, module: r.module ?? "", ...(r.summary ? { summary: r.summary } : {}), ...(r.url ? { url: r.url } : {}),
      ...(version ? { version } : {}), versions, ...(changed ? { changed } : {}),
      work: r.workDir ? toPosix(path.relative(loaded.root, r.workDir)) : null,
    };
  });
}

/** A dev kit dir's version: `version:` of its module.yaml, if it has one. */
function devkitVersion(dir: string): string | undefined {
  try {
    const v = (YAML.parse(fs.readFileSync(path.join(dir, "module.yaml"), "utf8")) as { version?: unknown } | null)?.version;
    return typeof v === "string" ? v : undefined;
  } catch { return undefined; }
}

/**
 * Where the dev kit lives inside this workspace (DIA-18, ENG-REQ-031): the dev kit the foundation belongs to when
 * that is a dev kit dir of its own (a module.yaml beside the foundation, not the workspace root itself), else the
 * foundation dir when it is inside the workspace; null when neither is (a workspace using an installed dev kit
 * elsewhere has no dev kit modules). Modules inside it are origin `devkit`, every other one `content`.
 */
export function devkitDir(loaded: LoadedWorkspace): string | null {
  const root = path.resolve(loaded.root);
  const foundation = path.resolve(root, loaded.file.foundation ?? "foundation");
  const kitDir = path.dirname(foundation);
  const within = (d: string) => { const rel = path.relative(root, d); return !rel.startsWith("..") && !path.isAbsolute(rel); };
  if (kitDir !== root && within(kitDir) && fs.existsSync(path.join(kitDir, "module.yaml"))) return kitDir;
  if (fs.existsSync(foundation) && within(foundation) && foundation !== root) return foundation;
  return null;
}

/**
 * The model's `workspace.devkit` (SPEC §1.2, WI-0027): the dev kit the workspace's foundation belongs to
 * (installed) and the one this engine runs from. Paths are relative to the workspace root when inside it.
 */
export function devkitView(loaded: LoadedWorkspace, diags: Diagnostics, engineDir = ENGINE_DEVKIT_DIR): DevkitView {
  const show = (abs: string) => {
    const rel = toPosix(path.relative(loaded.root, abs));
    // relative even when it goes up ("../.."), so an exported model is the same on every machine;
    // absolute only when there is no relative path (another drive)
    return rel === "" ? "." : path.isAbsolute(rel) ? toPosix(abs) : rel;
  };
  const foundation = path.resolve(loaded.root, loaded.file.foundation ?? "foundation");
  const kitDir = path.dirname(foundation);
  const engine = { path: show(engineDir), ...(devkitVersion(engineDir) ? { version: devkitVersion(engineDir)! } : {}) };
  const out: DevkitView = { foundation: show(foundation), engine, same: false };
  if (fs.existsSync(foundation) && fs.existsSync(path.join(kitDir, "module.yaml"))) {
    const repo = loaded.repos.find((r) => r.dir === kitDir)?.id;
    const version = devkitVersion(kitDir);
    out.installed = { path: show(kitDir), ...(repo ? { repo } : {}), ...(version ? { version } : {}) };
    out.same = path.resolve(kitDir) === path.resolve(engineDir);
    if (!out.same && version && engine.version && version !== engine.version)
      diags.info("devkit-version-differs", `the workspace's dev kit is ${version} (${out.installed.path}) but this engine runs from dev kit ${engine.version} (${engine.path})`);
  }
  return out;
}
