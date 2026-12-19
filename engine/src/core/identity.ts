// Verification key (SPEC §2.4, MOD-8, WI-0030): a verify record stays valid while the module's closure AND
// its env identity are unchanged. The identity is what a result depends on besides the code: build flags and
// configuration, toolchain and container image, and for hardware the board and its firmware.
//
// Declared per env name in devkit.workspace.yaml `envs:` (shared by every module with that env) and per
// module in `verify[].identity` (wins per key). A value is a literal string, or `{ file: <path> }`: the
// sha256 of that file (path relative to the declaring file's dir, inside the workspace), e.g. a Dockerfile
// or a CMake preset that lives outside the module and so is not in its closure.
import fs from "node:fs";
import path from "node:path";
import { cmp, type Diagnostics } from "./diag.ts";
import { canonicalJson, fileSha256, sha256Hex } from "./hash.ts";
import { toPosix, type LoadedModule } from "./loader.ts";
import type { IdentitySpec, TravelerRecord } from "./types.ts";

export type Identity = Record<string, string>;

/** Resolve one spec map against `baseDir`; a missing or escaping file is a diagnostic and the value "missing". */
function resolveSpec(spec: IdentitySpec | undefined, baseDir: string, root: string, where: string, diags?: Diagnostics, module?: string): Identity {
  const out: Identity = {};
  if (!spec || typeof spec !== "object") return out;
  for (const [k, v] of Object.entries(spec)) {
    if (typeof v === "string") { out[k] = v; continue; }
    if (v && typeof v === "object" && typeof (v as { file?: unknown }).file === "string") {
      const file = path.resolve(baseDir, (v as { file: string }).file);
      const rel = path.relative(root, file);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        diags?.error("identity-outside-workspace", `${where}: identity '${k}' file ${(v as { file: string }).file} is outside the workspace`, module);
        out[k] = "missing";
        continue;
      }
      try { out[k] = `sha256:${fileSha256(file)}`; } catch {
        diags?.error("identity-file-missing", `${where}: identity '${k}' file ${toPosix(rel)} does not exist`, module);
        out[k] = "missing";
      }
    }
  }
  return out;
}

/** The current identity of one env of a module: workspace `envs.<env>`, then the module's `identity` on top. */
export function envIdentity(root: string, workspaceEnvs: Record<string, IdentitySpec> | undefined, m: LoadedModule, env: string, diags?: Diagnostics): Identity {
  const ws = resolveSpec(workspaceEnvs?.[env], root, root, `devkit.workspace.yaml envs.${env}`, diags, m.id);
  const decl = (m.manifest.verify ?? []).find((e) => e.env === env)?.identity;
  const own = resolveSpec(decl, m.dir, root, `verify ${env}`, diags, m.id);
  const merged = { ...ws, ...own };
  return Object.fromEntries(Object.entries(merged).sort(([a], [b]) => cmp(a, b)));
}

/** The key: the closure itself when the env has no identity (older records stay valid), else sha256(closure + identity). */
export function verifyKey(closure: string, identity: Identity): string {
  if (!Object.keys(identity).length) return closure;
  return "sha256:" + sha256Hex(`${closure}\n${canonicalJson(identity)}`);
}

/** A record's key: as written, else computed from what it recorded (records before WI-0030 have closure only). */
export const recordKey = (r: TravelerRecord): string => r.key ?? verifyKey(r.closure, r.identity ?? {});

/** Why a record no longer matches: "closure changed", "toolchain: gcc-12 -> gcc-13", "image changed". Empty = matches. */
export function staleReasons(r: TravelerRecord, closure: string, identity: Identity): string[] {
  const out: string[] = [];
  if (r.closure !== closure) out.push("closure changed");
  const was = r.identity ?? {};
  for (const k of [...new Set([...Object.keys(was), ...Object.keys(identity)])].sort(cmp)) {
    if (was[k] === identity[k]) continue;
    const show = (v?: string) => (v === undefined ? "none" : v.startsWith("sha256:") ? v.slice(7, 15) : v);
    out.push(was[k] === undefined ? `${k} added` : identity[k] === undefined ? `${k} removed` : `${k}: ${show(was[k])} -> ${show(identity[k])}`);
  }
  if (!out.length && recordKey(r) !== verifyKey(closure, identity)) out.push("key changed");
  return out;
}
