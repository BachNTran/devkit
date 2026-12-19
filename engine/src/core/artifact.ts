// Read one artifact of a module, for the hub's code view (SPEC §5.2, WI-0014). Read-only and confined:
// only a path listed in the module's artifacts (SPEC §2) is served, never anything else in the tree.
import fs from "node:fs";
import path from "node:path";
import type { Built } from "./model.ts";

export const ARTIFACT_MAX_BYTES = 1_000_000;

export interface ArtifactText {
  module: string; path: string; role: string; sha256: string; size: number; language: string;
  text?: string;                     // absent when binary or too large
  binary?: boolean; truncated?: boolean;
}

const LANG: Record<string, string> = {
  ".c": "c", ".h": "c", ".cpp": "cpp", ".hpp": "cpp", ".cc": "cpp", ".ts": "ts", ".tsx": "ts", ".js": "js", ".mjs": "js",
  ".jsx": "js", ".py": "python", ".sh": "shell", ".bash": "shell", ".yaml": "yaml", ".yml": "yaml", ".json": "json",
  ".md": "markdown", ".css": "css", ".html": "html", ".cmake": "cmake", ".txt": "text", ".toml": "toml", ".rs": "rust", ".go": "go",
};
export function languageOf(p: string): string {
  const base = path.basename(p);
  if (base === "CMakeLists.txt") return "cmake";
  if (base === "Makefile" || base === "Dockerfile") return base.toLowerCase();
  return LANG[path.extname(p).toLowerCase()] ?? "text";
}

/** `src/x.c`, `src/x.c:42` or `src/x.c#L42` -> { path: "src/x.c", line: 42 } (a block's `source:` entry). */
export function splitSourceRef(ref: string): { path: string; line?: number } {
  const m = /^(.*?)(?::(\d+)|#L(\d+))$/.exec(ref);
  return m ? { path: m[1]!, line: Number(m[2] ?? m[3]) } : { path: ref };
}

export class ArtifactError extends Error {
  readonly status: number;
  constructor(msg: string, status: number) { super(msg); this.status = status; }
}

/**
 * Read at most `max` bytes of `<moduleDir>/<rel>`, only if its real path (every symlink resolved,
 * directories too, e.g. d -> ~/.ssh) is inside the module's real dir and it is a regular file.
 * Gone: 404; outside or not a file: 403. Shared by the code view and the tool blocks' header text.
 */
export function readConfined(moduleDir: string, rel: string, max: number): { buf: Buffer; size: number } {
  const file = path.resolve(moduleDir, rel);
  let real: string, realDir: string;
  try { real = fs.realpathSync(file); realDir = fs.realpathSync(moduleDir); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new ArtifactError(`'${rel}' does not exist`, 404);
    throw new ArtifactError(`'${rel}' cannot be read`, 403);
  }
  const back = path.relative(realDir, real);
  if (!back || back.startsWith("..") || path.isAbsolute(back)) throw new ArtifactError(`'${rel}' resolves outside the module`, 403);
  const st = fs.lstatSync(file);
  if (!st.isFile()) throw new ArtifactError(`'${rel}' is not a regular file`, 403);
  const buf = Buffer.alloc(Math.min(st.size, max));
  const fd = fs.openSync(real, "r");
  try { fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); }
  return { buf, size: st.size };
}

export function readArtifact(built: Built, moduleId: string, rel: string): ArtifactText {
  const view = built.model.modules[moduleId];
  const mod = built.modules.get(moduleId);
  if (!view || !mod) throw new ArtifactError(`unknown module '${moduleId}'`, 404);
  const p = splitSourceRef(String(rel ?? "")).path;
  const art = view.artifacts.find((a) => a.path === p);
  if (!art) throw new ArtifactError(`'${p}' is not an artifact of ${moduleId}`, 404);
  const { buf, size } = readConfined(mod.dir, art.path, ARTIFACT_MAX_BYTES);
  const out: ArtifactText = { module: moduleId, path: art.path, role: art.role, sha256: art.sha256, size, language: languageOf(art.path) };
  if (buf.subarray(0, 8000).includes(0)) return { ...out, binary: true };
  return { ...out, text: buf.toString("utf8"), ...(size > ARTIFACT_MAX_BYTES ? { truncated: true } : {}) };
}
