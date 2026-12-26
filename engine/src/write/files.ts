// The one write store (WI-0036, D-109). Every file the engine writes goes through here:
// - `safeWrite` / `safeRemove` / `safeCopy`: atomic (unique temp file, then rename), confined to an allowed
//   dir checked after resolving symlinks, so no link can carry a write outside it;
// - `readJsonFile` / `readYamlFile`: a missing file is `undefined`, an unreadable or broken one is a
//   WriteError — a corrupt record is never silently replaced by an empty one;
// - `withWriteLock`: one lock file per workspace (`<root>/.devkit/write.lock`) held around every
//   read-modify-write, so the hub, MCP agents and the CLI (separate processes) never lose an update.
//   Single writer at a time (D-109); a lock older than LOCK_STALE_MS or held by a dead process is taken over.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";

export class WriteError extends Error {}

export const json = (x: unknown): string => JSON.stringify(x, null, 2) + "\n";

/** Nearest existing ancestor, resolved through symlinks (the dir itself if it exists). */
function realExisting(p: string): string {
  let cur = path.resolve(p);
  const rest: string[] = [];
  for (;;) {
    try { return path.join(fs.realpathSync(cur), ...rest.reverse()); } catch { /* not there yet */ }
    const up = path.dirname(cur);
    if (up === cur) return path.join(cur, ...rest.reverse());
    rest.push(path.basename(cur));
    cur = up;
  }
}

const inside = (dir: string, target: string): boolean => {
  const rel = path.relative(dir, target);
  return rel !== "" && !rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel);
};

/** Throws unless `file` (after resolving symlinks of its dir) is inside `allowedDir`; returns the absolute target. */
export function checkTarget(allowedDir: string, file: string): string {
  const dir = realExisting(allowedDir);
  const target = path.resolve(file);
  const real = path.join(realExisting(path.dirname(target)), path.basename(target));
  if (!inside(dir, real)) throw new WriteError(`refusing to write ${target}: outside ${path.resolve(allowedDir)}`);
  try { if (fs.lstatSync(target).isSymbolicLink()) throw new WriteError(`refusing to write ${target}: it is a symlink`); } catch (e) { if (e instanceof WriteError) throw e; }
  return target;
}

/** Write `content` to `file` atomically: a unique temp file beside it, then rename. No confinement (use safeWrite). */
export function writeAtomic(file: string, content: string | Uint8Array, mode?: number): void {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  try {
    fs.writeFileSync(tmp, content, mode === undefined ? undefined : { mode }); // a secret is never readable by others, not even as the temp file
    fs.renameSync(tmp, target);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
    throw e;
  }
}

export function safeWrite(allowedDir: string, file: string, content: string | Uint8Array, mode?: number): void {
  writeAtomic(checkTarget(allowedDir, file), content, mode);
}

export function safeRemove(allowedDir: string, file: string): boolean {
  const target = checkTarget(allowedDir, file);
  if (!fs.existsSync(target)) return false;
  fs.rmSync(target);
  return true;
}

/** Copy `from` to `to` atomically (into `allowedDir`). */
export function safeCopy(allowedDir: string, from: string, to: string): void {
  safeWrite(allowedDir, to, fs.readFileSync(from));
}

/** Missing -> undefined. Unreadable, not JSON, or not an object -> WriteError naming the file. */
export function readJsonFile<T>(file: string, what = path.basename(file)): T | undefined {
  let text: string;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new WriteError(`${what} cannot be read (${(e as Error).message}); nothing written`);
  }
  let data: unknown;
  try { data = JSON.parse(text); } catch (e) {
    throw new WriteError(`${what} is not valid JSON (${(e as Error).message}); fix or restore it — nothing written`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new WriteError(`${what} is not a JSON object; fix or restore it — nothing written`);
  return data as T;
}

/** Missing or empty -> undefined. Unreadable or not YAML -> WriteError naming the file. */
export function readYamlFile<T>(file: string, what = path.basename(file)): T | undefined {
  let text: string;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new WriteError(`${what} cannot be read (${(e as Error).message}); nothing written`);
  }
  const doc = YAML.parseDocument(text);
  if (doc.errors.length) throw new WriteError(`${what} is not valid YAML (${doc.errors[0]!.message.split("\n")[0]!}); fix or restore it — nothing written`);
  const data = doc.toJS() as unknown;
  if (data === null || data === undefined) return undefined;
  if (typeof data !== "object" || Array.isArray(data)) throw new WriteError(`${what} is not a YAML mapping; fix or restore it — nothing written`);
  return data as T;
}

// ---------- the write lock ----------

export const LOCK_STALE_MS = 30_000;
export const LOCK_WAIT_MS = 5_000;
export const lockFile = (root: string): string => path.join(path.resolve(root), ".devkit", "write.lock");

const held = new Map<string, number>(); // lock file -> depth, so nested writes in one process do not deadlock
const nap = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

/** True when the lock may be taken over: too old, or held by a process on this host that is gone. */
function stale(file: string, now: number): boolean {
  try {
    const st = fs.statSync(file);
    if (now - st.mtimeMs > LOCK_STALE_MS) return true;
    const owner = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: number; host?: string };
    return owner.host === os.hostname() && typeof owner.pid === "number" && owner.pid !== process.pid && !alive(owner.pid);
  } catch { return false; } // vanished or half-written: try again
}

/** Run `fn` holding the workspace write lock (D-109). Throws WriteError if another writer holds it for LOCK_WAIT_MS. */
export function withWriteLock<T>(root: string, fn: () => T, opts: { waitMs?: number } = {}): T {
  const file = lockFile(root);
  const depth = held.get(file) ?? 0;
  if (depth > 0) {
    held.set(file, depth + 1);
    try { return fn(); } finally { held.set(file, depth); }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const until = Date.now() + (opts.waitMs ?? LOCK_WAIT_MS);
  for (let wait = 5; ; wait = Math.min(wait * 2, 100)) {
    try {
      const fd = fs.openSync(file, "wx");
      try { fs.writeSync(fd, JSON.stringify({ pid: process.pid, host: os.hostname(), at: new Date().toISOString() })); } finally { fs.closeSync(fd); }
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (stale(file, Date.now())) { try { fs.rmSync(file, { force: true }); } catch { /* raced */ } continue; }
      if (Date.now() >= until) throw new WriteError("another writer holds the workspace write lock; try again");
      nap(wait);
    }
  }
  held.set(file, 1);
  try { return fn(); } finally {
    held.delete(file);
    try { fs.rmSync(file, { force: true }); } catch { /* already gone */ }
  }
}
