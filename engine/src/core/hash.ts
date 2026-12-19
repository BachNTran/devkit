// Content addressing (SPEC §2.3, §2.4): artifact expansion, file/module/closure/node hashes.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import fg from "fast-glob";
import { cmp, type Diagnostics } from "./diag.ts";
import { toPosix, type LoadedModule } from "./loader.ts";
import type { FacetEdge, FacetNode } from "./types.ts";

/** Never part of a module's artifacts or hash (SPEC §2 rules). */
export const ALWAYS_EXCLUDED = [
  "**/traveler.json", "**/module.lock.json", "**/feedback.yaml", "**/*.draft.yaml", "**/build/**", "**/node_modules/**", "**/dist/**", "**/.git/**", "**/*.layout.json",
];
/** Used when a manifest declares no `artifacts`: hash everything in the module dir (safe default). */
export const DEFAULT_ARTIFACTS = { files: ["**/*"] };

export interface ArtifactFile { role: string; path: string; sha256: string }

export const sha256Hex = (data: string | Buffer): string => crypto.createHash("sha256").update(data).digest("hex");
export const fileSha256 = (file: string): string => sha256Hex(fs.readFileSync(file));

/**
 * Expand a module's artifact globs into files (posix paths relative to the module dir).
 * module.yaml comes first as role `manifest`; a file matched by several roles keeps the first
 * role in manifest order. Files inside nested module dirs are excluded. Sorted by path.
 */
export function expandArtifacts(m: LoadedModule, diags?: Diagnostics): ArtifactFile[] {
  const ignore = [...ALWAYS_EXCLUDED];
  for (const d of m.nestedDirs) ignore.push(`${fg.escapePath(toPosix(path.relative(m.dir, d)))}/**`);
  const byPath = new Map<string, ArtifactFile>();
  const add = (role: string, rel: string) => {
    if (byPath.has(rel)) return;
    try { byPath.set(rel, { role, path: rel, sha256: fileSha256(path.join(m.dir, rel)) }); } catch (e) {
      // left out of the hash, and said so: a hash that changes for no visible reason is worse (finding 16)
      diags?.error("artifact-unreadable", `${rel}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}; left out of the hash`, m.id);
    }
  };
  add("manifest", toPosix(path.relative(m.dir, m.manifestFile)));
  const roles = m.manifest.artifacts ?? (m.isRoot ? {} : DEFAULT_ARTIFACTS);
  for (const [role, globs] of Object.entries(roles)) {
    for (const pattern of Array.isArray(globs) ? globs : []) {
      if (typeof pattern !== "string") continue;
      if (path.isAbsolute(pattern) || pattern.split("/").includes("..")) {
        diags?.warn("artifact-outside-module", `artifacts.${role}: '${pattern}' points outside the module dir; ignored`, m.id);
        continue;
      }
      const hits = fg.sync(pattern, { cwd: m.dir, ignore, dot: true, onlyFiles: true, followSymbolicLinks: false });
      if (hits.length === 0 && !m.isRoot) {
        if (fg.isDynamicPattern(pattern)) diags?.info("artifact-no-match", `artifacts.${role}: '${pattern}' matches no files`, m.id);
        else diags?.warn("artifact-missing", `artifacts.${role}: '${pattern}' does not exist`, m.id);
      }
      for (const rel of hits.sort()) add(role, rel);
    }
  }
  return [...byPath.values()].sort((a, b) => cmp(a.path, b.path));
}

/** "sha256:" + sha256 of "<path>\t<sha256>\n" lines sorted by path. */
export function moduleHash(files: ArtifactFile[]): string {
  const lines = [...files].sort((a, b) => cmp(a.path, b.path)).map((f) => `${f.path}\t${f.sha256}\n`).join("");
  return "sha256:" + sha256Hex(lines);
}

/** "sha256:" + sha256 of own hash and each dependency closure (already sorted by module id), one per line. */
export function closureHash(own: string, depClosures: string[]): string {
  return "sha256:" + sha256Hex([own, ...depClosures].map((l) => l + "\n").join(""));
}

/** Module ids a module depends on through requires/implements (deduped, sorted, self excluded). */
export function dependencyIds(m: { id: string; manifest: { requires?: { interface: string }[]; implements?: string[] } }): string[] {
  const refs = [...(m.manifest.requires ?? []).map((r) => r.interface), ...(m.manifest.implements ?? [])];
  return [...new Set(refs.map((r) => r.split("#")[0]!).filter((id) => id && id !== m.id))].sort(cmp);
}

/**
 * Closure hashes for all modules. `deps` must only contain existing module ids.
 * A dependency that closes a cycle is reported (closure-cycle) and left out of the closure.
 */
export function computeClosures(hashes: Map<string, string>, deps: Map<string, string[]>, diags?: Diagnostics): Map<string, string> {
  const out = new Map<string, string>();
  const visiting: string[] = [];
  const reported = new Set<string>();
  const visit = (id: string): string => {
    const done = out.get(id);
    if (done) return done;
    visiting.push(id);
    const closures: string[] = [];
    for (const d of deps.get(id) ?? []) {
      const at = visiting.indexOf(d);
      if (at >= 0) {
        const cycle = [...visiting.slice(at), d];
        const key = [...cycle.slice(0, -1)].sort().join(",");
        if (!reported.has(key)) {
          reported.add(key);
          diags?.error("closure-cycle", `dependency cycle: ${cycle.join(" -> ")}`, id);
        }
        continue;
      }
      closures.push(visit(d));
    }
    visiting.pop();
    const c = closureHash(hashes.get(id)!, closures);
    out.set(id, c);
    return c;
  };
  for (const id of [...hashes.keys()].sort(cmp)) visit(id);
  return out;
}

/** JSON with sorted object keys, no whitespace, undefined members dropped. */
export function canonicalJson(x: unknown): string {
  if (Array.isArray(x)) return "[" + x.map((v) => canonicalJson(v === undefined ? null : v)).join(",") + "]";
  if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
  }
  return JSON.stringify(x);
}

/**
 * Block hash (SPEC §2.4): first 16 hex of sha256(canonicalJson([node fields, sorted outgoing edges])).
 * Node fields = {kind,label,detail,module,facet,source,group,style} as authored; edges = [to,kind,label] sorted.
 */
export function nodeHash(node: FacetNode, edges: readonly Pick<FacetEdge, "from" | "to" | "kind" | "label">[], docText?: string): string {
  const { kind, label, detail, doc, module, facet, source, group, style } = node;
  const out = edges.filter((e) => e.from === node.id).map((e): [string, string, string] => [e.to, e.kind, e.label ?? ""]);
  out.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]) || cmp(a[2], b[2]));
  return sha256Hex(canonicalJson([{ kind, label, detail, doc, docText, module, facet, source, group, style }, out])).slice(0, 16);
}

/** Release scope hash (SPEC §4): "sha256:" + sha256 of sorted item ids joined by "\n". */
export const scopeHash = (ids: string[]): string => "sha256:" + sha256Hex([...ids].sort(cmp).join("\n"));
