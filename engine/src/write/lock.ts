// Writes module.lock.json (SPEC §2.3). The lock is excluded from the hash, so writing it never changes it.
import { moduleFiles } from "../core/access.ts";
import path from "node:path";
import type { Built } from "../core/model.ts";
import type { LockFile } from "../core/types.ts";
import { json, safeWrite, WriteError, withWriteLock } from "./files.ts";

export function lockFor(built: Built, moduleId: string): LockFile {
  const v = built.model.modules[moduleId];
  if (!v || moduleId === "workspace") throw new WriteError(`unknown module '${moduleId}'`);
  return { devkit: 1, module: v.id, hash: v.hash, closure: v.closure, files: v.artifacts.map((a) => ({ path: a.path, role: a.role, sha256: a.sha256 })) };
}

/** Returns true if the file content changed. */
function writeLockUnlocked(built: Built, moduleId: string): boolean {
  const lock = lockFor(built, moduleId);
  const m = moduleFiles(built, moduleId)!;
  const before = m.lock ? json(m.lock) : "";
  const text = json(lock);
  if (before === text) return false;
  safeWrite(m.dir, path.join(m.dir, "module.lock.json"), text);
  return true;
}

/** writeLock under the workspace write lock (D-109, WI-0036). */
export function writeLock(built: Built, moduleId: string): boolean {
  return withWriteLock(built.root, () => writeLockUnlocked(built, moduleId));
}
