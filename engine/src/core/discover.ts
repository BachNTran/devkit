// Finding the workspace and the modules in it (directories with module.yaml). Read-only.
import fs from "node:fs";
import path from "node:path";

export const WORKSPACE_FILE = "devkit.workspace.yaml";
export const MODULE_FILE = "module.yaml";
export const ROOT_ID = "workspace";
/** Directories never descended into when discovering modules. */
const SKIP_DIRS = new Set(["node_modules", "build", "dist"]);

/** Nearest ancestor (inclusive) containing devkit.workspace.yaml, or null. */
export function findWorkspaceRoot(start: string): string | null {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, WORKSPACE_FILE))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export const toPosix = (p: string): string => p.split(path.sep).join("/");

/** Depth-first: dirs containing module.yaml. Stops at nested workspaces, dot-dirs and build output. */
export function discover(dir: string, parentDir: string | null, out: { dir: string; parentDir: string | null }[]): void {
  const isModule = fs.existsSync(path.join(dir, MODULE_FILE));
  if (isModule) out.push({ dir, parentDir });
  const next = isModule ? dir : parentDir;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!e.isDirectory() || e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
    const sub = path.join(dir, e.name);
    if (fs.existsSync(path.join(sub, WORKSPACE_FILE))) continue; // a nested workspace (e.g. a test fixture) is opaque
    discover(sub, next, out);
  }
}

export const isDir = (p: string): boolean => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

export function listFiles(dir: string, re: RegExp): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => path.join(dir, f));
}
