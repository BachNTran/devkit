// The records layer (LAY-12, WI-0054, SPEC §1.4): what the engine writes at run time that is not source —
// chat threads, agent status and activity, the inbox, seen marks — lives per repo on the `devkit/records`
// branch, checked out as a git worktree at <repo>/.devkit/records/ (ignored on main). Only
// `devkit records commit` commits there, and never on another branch. A repo that is not a git repo keeps
// the same folder, unversioned. Secrets and approvals stay in the data dir (SPEC §2.4), never here.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { reposOf, workspaceWorkDir } from "../core/access.ts";
import type { Built } from "../core/model.ts";
import { safeWrite, withWriteLock, WriteError } from "./files.ts";

export const RECORDS_BRANCH = "devkit/records";
/** The stores that lived in the workspace work dir before the records layer (moved by migrateRecords). */
export const MIGRATED_STORES = ["chat", "agents", "inbox"] as const;

/** The dir a repo's records belong to: the nearest dir from the repo up to the workspace root that holds .git, else the root. */
function repoTop(built: Built, repo?: string): string {
  if (!repo) return built.root;
  const r = reposOf(built).find((x) => x.id === repo);
  if (!r) throw new WriteError(`unknown repo '${repo}'`);
  for (let d = path.resolve(r.dir); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, ".git"))) return d;
    if (d === built.root || path.dirname(d) === d) return built.root;
  }
}

/** <repo>/.devkit/records: the workspace's when `repo` is not given. */
export const recordsDir = (built: Built, repo?: string): string => path.join(repoTop(built, repo), ".devkit", "records");

const git = (cwd: string, args: string[], input?: string): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], ...(input !== undefined ? { input } : {}) }).trim();
const gitOk = (cwd: string, args: string[]): boolean => { try { git(cwd, args); return true; } catch { return false; } };
const gitError = (what: string, e: unknown) => new WriteError(`${what}: ${String((e as { stderr?: string }).stderr || (e as Error).message).trim().split("\n")[0]}`);
/** An identity for the engine's own commits, only when git has none configured. */
const who = (cwd: string): string[] => (gitOk(cwd, ["config", "user.email"]) ? [] : ["-c", "user.name=devkit", "-c", "user.email=devkit@localhost"]);
const branchOf = (dir: string): string => { try { return git(dir, ["symbolic-ref", "-q", "--short", "HEAD"]); } catch { return "(detached)"; } };

export interface RecordsInit { dir: string; branch: string; created: boolean; ignoreAdded: boolean; kept: string[] }

/** Make sure `.devkit/` is ignored on main; true when it had to be added to the repo's .gitignore. */
function ensureIgnored(top: string): boolean {
  if (gitOk(top, ["check-ignore", "-q", path.join(".devkit", "records")])) return false;
  const file = path.join(top, ".gitignore");
  const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  safeWrite(top, file, `${old}${old && !old.endsWith("\n") ? "\n" : ""}/.devkit/\n`);
  return true;
}

/** Move every file under `from` to the same place under `to`; a file already there is left in `from` and listed in `kept`. */
function moveTree(from: string, to: string, moved: string[], kept: string[], dryRun = false): void {
  if (!fs.existsSync(from)) return;
  if (fs.lstatSync(from).isDirectory()) {
    for (const e of fs.readdirSync(from)) moveTree(path.join(from, e), path.join(to, e), moved, kept, dryRun);
    if (!dryRun && !fs.readdirSync(from).length) fs.rmdirSync(from);
    return;
  }
  if (fs.existsSync(to)) { kept.push(from); return; }
  moved.push(from);
  if (dryRun) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
}

function initUnlocked(built: Built, repo?: string): RecordsInit {
  const top = repoTop(built, repo), dir = recordsDir(built, repo), rel = path.relative(built.root, dir) || ".";
  if (!fs.existsSync(path.join(top, ".git"))) throw new WriteError(`${top} is not a git repository; its records stay a plain folder at ${rel}`);
  if (fs.existsSync(path.join(dir, ".git"))) {
    const head = branchOf(dir);
    if (head !== RECORDS_BRANCH) throw new WriteError(`${rel} is checked out on '${head}', not ${RECORDS_BRANCH}`);
    return { dir, branch: RECORDS_BRANCH, created: false, ignoreAdded: ensureIgnored(top), kept: [] };
  }
  const ignoreAdded = ensureIgnored(top);
  try {
    if (!gitOk(top, ["rev-parse", "--verify", "-q", `refs/heads/${RECORDS_BRANCH}`])) {
      if (gitOk(top, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${RECORDS_BRANCH}`])) git(top, ["branch", RECORDS_BRANCH, `origin/${RECORDS_BRANCH}`]);
      else { // a root commit of the empty tree: the branch shares no history with main
        const tree = git(top, ["mktree"], "");
        git(top, ["branch", RECORDS_BRANCH, git(top, [...who(top), "commit-tree", tree, "-m", "devkit records"])]);
      }
    }
  } catch (e) { throw gitError(`cannot create branch ${RECORDS_BRANCH}`, e); }
  // records written before init (a plain folder) are set aside, then moved into the worktree
  const aside = fs.existsSync(dir) ? `${dir}.before-init-${Date.now()}` : null;
  if (aside) fs.renameSync(dir, aside);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  try { git(top, ["worktree", "prune"]); git(top, ["worktree", "add", "-q", dir, RECORDS_BRANCH]); } catch (e) {
    if (aside) fs.renameSync(aside, dir);
    throw gitError(`cannot check out ${RECORDS_BRANCH} at ${rel}`, e);
  }
  const kept: string[] = [];
  if (aside) moveTree(aside, dir, [], kept);
  return { dir, branch: RECORDS_BRANCH, created: true, ignoreAdded, kept: kept.map((f) => path.relative(built.root, f)) };
}

/** `devkit records init [<repo>]`: the records branch and its worktree; reuses origin's branch when there is one. */
export function initRecords(built: Built, repo?: string): RecordsInit {
  return withWriteLock(built.root, () => initUnlocked(built, repo));
}

/**
 * What every records writer calls first (under the write lock): the workspace's records dir, created on first
 * use as the records worktree when the workspace is a git repo, else as a plain folder.
 */
export function openRecords(built: Built): string {
  const dir = recordsDir(built);
  if (fs.existsSync(dir)) return dir;
  if (fs.existsSync(path.join(built.root, ".git"))) {
    // shortcut: when git is missing or refuses, the record is still kept in the plain folder; `records init` says why
    try { initUnlocked(built); } catch { /* fall through */ }
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export interface RecordsCommit { dir: string; committed: boolean; files: number; commit?: string }

/** `devkit records commit [<repo>]`: commit every change in the records worktree, on the records branch only. */
export function commitRecords(built: Built, opts: { repo?: string; message?: string } = {}): RecordsCommit {
  const dir = recordsDir(built, opts.repo), rel = path.relative(built.root, dir);
  return withWriteLock(built.root, () => {
    if (!fs.existsSync(path.join(dir, ".git"))) throw new WriteError(`${rel} is not the records worktree; run \`devkit records init\` first`);
    const head = branchOf(dir);
    if (head !== RECORDS_BRANCH) throw new WriteError(`refusing to commit: ${rel} is on '${head}', not ${RECORDS_BRANCH}`);
    try {
      git(dir, ["add", "-A", "."]);
      const files = git(dir, ["diff", "--cached", "--name-only"]).split("\n").filter(Boolean).length;
      if (!files) return { dir, committed: false, files: 0 };
      git(dir, [...who(dir), "commit", "-q", "-m", opts.message?.trim() || `records: ${new Date().toISOString()}`]);
      return { dir, committed: true, files, commit: git(dir, ["rev-parse", "--short", "HEAD"]) };
    } catch (e) { throw gitError("records commit failed", e); }
  });
}

export interface RecordsMigration { dir: string; moved: string[]; kept: string[]; dryRun: boolean }

/**
 * `devkit records migrate [--dry-run]`: move chat, agents and inbox from the workspace work dir into the records
 * dir (initialising it first). A file already in the records dir is never overwritten: it stays where it was, listed in `kept`.
 */
export function migrateRecords(built: Built, opts: { dryRun?: boolean } = {}): RecordsMigration {
  return withWriteLock(built.root, () => {
    const dir = opts.dryRun ? recordsDir(built) : fs.existsSync(path.join(built.root, ".git")) ? initUnlocked(built).dir : openRecords(built);
    const work = workspaceWorkDir(built) ?? path.join(built.root, "work");
    const moved: string[] = [], kept: string[] = [];
    for (const s of MIGRATED_STORES) moveTree(path.join(work, s), path.join(dir, s), moved, kept, opts.dryRun);
    const rel = (f: string) => path.relative(built.root, f);
    return { dir, moved: moved.map(rel), kept: kept.map(rel), dryRun: !!opts.dryRun };
  });
}
