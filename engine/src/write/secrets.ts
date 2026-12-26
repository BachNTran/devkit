// Bring your own API key (SPEC §4.13, WI-0079): the dev kit user's Anthropic API key, entered once on the hub
// behind the approver passcode. Stored only in <data dir>/secrets.json (mode 0600, outside the repo when
// DEVKIT_DATA is set; refused when that file would not be ignored by git), never in git, records, logs, the model
// or any answer: callers see only whether a key is set and its last 4 characters. `devkit secrets exec` is the one
// reader that hands the key on, as ANTHROPIC_API_KEY in the environment of the command it runs.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../core/loader.ts";
import { json, safeRemove, safeWrite, withWriteLock, WriteError } from "./files.ts";

interface SecretsFile { devkit: 1; anthropicKey?: { key: string; at: string } }
export interface SecretsStatus { anthropicKey: boolean; last4?: string }

/** An Anthropic key: `sk-ant-` then letters, digits, `-` and `_` only (no space, quote or newline to leak into a shell). */
const KEY = /^sk-ant-[A-Za-z0-9_-]{16,400}$/;

export const secretsFile = (root: string): string => path.join(dataDir(root), "secrets.json");

// never readJsonFile: its error quotes the parser's message, which can carry part of the file (the key)
function stored(root: string): SecretsFile {
  let text: string;
  try { text = fs.readFileSync(secretsFile(root), "utf8"); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { devkit: 1 };
    throw new WriteError("secrets.json in the data dir cannot be read");
  }
  try {
    const d = JSON.parse(text) as SecretsFile;
    if (d && typeof d === "object") return d;
  } catch { /* below */ }
  throw new WriteError("secrets.json in the data dir is broken; delete it and enter the key again");
}

/** Whether a key is set and its last 4 characters. Never the key. */
export function secretsStatus(root: string): SecretsStatus {
  const k = stored(root).anthropicKey?.key;
  return k ? { anthropicKey: true, last4: k.slice(-4) } : { anthropicKey: false };
}

/** A data dir inside a git work tree must be ignored there, or the key could be committed. */
function refuseTracked(root: string, file: string): void {
  const rel = path.relative(path.resolve(root), file);
  if (rel.startsWith("..") || path.isAbsolute(rel) || !fs.existsSync(path.join(root, ".git"))) return;
  const r = spawnSync("git", ["check-ignore", "-q", rel], { cwd: root, stdio: "ignore" });
  if (r.status !== 0) throw new WriteError(`refusing to store the key: ${path.dirname(rel)}/ is not ignored by git (set DEVKIT_DATA outside the repo, or ignore it)`);
}

/** Store (or replace) the key. A malformed key is refused without echoing it. */
export function setAnthropicKey(root: string, key: unknown, now = new Date()): SecretsStatus {
  const k = typeof key === "string" ? key.trim() : "";
  if (!KEY.test(k)) throw new WriteError("that is not an Anthropic API key (sk-ant-…, letters, digits, - and _ only)");
  const file = secretsFile(root);
  refuseTracked(root, file);
  return withWriteLock(root, () => {
    const s = stored(root);
    s.anthropicKey = { key: k, at: now.toISOString() };
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    safeWrite(dataDir(root), file, json(s), 0o600);
    return secretsStatus(root);
  });
}

/** Remove the key; false when none was set. */
export function removeAnthropicKey(root: string): boolean {
  return withWriteLock(root, () => {
    const s = stored(root);
    if (!s.anthropicKey) return false;
    delete s.anthropicKey;
    const file = secretsFile(root);
    if (Object.keys(s).length <= 1) safeRemove(dataDir(root), file);
    else safeWrite(dataDir(root), file, json(s), 0o600);
    return true;
  });
}

/** The key itself, for `devkit secrets exec` only (never print, log or return it). */
export const anthropicKey = (root: string): string | undefined => stored(root).anthropicKey?.key || undefined;
