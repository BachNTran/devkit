// Import a repo into the workspace (SPEC §1.3, WI-0028, WAY-15): clone it on the server from its main
// branch with all its submodules, then add it to devkit.workspace.yaml. Its docs, work and versions come
// with it (§4.1). Only the owner starts an import (CLI or hub); agents have no MCP tool for it. A URL
// that carries credentials is refused: the workspace file is committed, so no secret may go into it;
// private repos authenticate through git's own credential helper or SSH keys.
import { reposOf } from "../core/access.ts";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { buildWorkspace, type Built } from "../core/model.ts";
import { WORKSPACE_FILE, MODULE_FILE } from "../core/loader.ts";
import { safeWrite, withWriteLock, WriteError } from "./files.ts";

export interface ImportInput { url: string; id?: string; path?: string; branch?: string; allowFile?: boolean }
export interface ImportResult { id: string; path: string; url: string; branch: string; module: string; modules: number; errors: number }

const ID = /^[a-z0-9._-]+$/;
const BRANCH = /^[A-Za-z0-9._/-]+$/;

/**
 * Throws unless `url` is https/ssh/git or scp-like (`git@host:path`), with no password or token in it in any
 * form. `file:` (a local path) only with `allowFile`, which the CLI sets on request and HTTP never does.
 */
export function checkCloneUrl(url: string, opts: { allowFile?: boolean } = {}): void {
  if (typeof url !== "string" || !url.trim()) throw new WriteError("import needs a `url`");
  if (url.startsWith("-") || /\s/.test(url)) throw new WriteError(`not a git URL: '${url}'`);
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(url)) {
    // scp-like: [user@]host:path — a user part with a ':' (user:pass@) carries a password
    const scp = /^(?:([^@/:\s]+)@)?([A-Za-z0-9.-]+):(?!\/\/)(\S+)$/.exec(url);
    if (!scp || /^[^@]*:[^@]*@/.test(url)) {
      if (/^[^/@]*:[^/@]*@/.test(url)) throw new WriteError("the URL carries credentials; use git's credential helper or an SSH key instead (no secrets in files)");
      throw new WriteError(`not a git URL: '${url}'`);
    }
    return; // git@github.com:owner/repo.git — the user part is a login name, not a secret
  }
  let u: URL;
  try { u = new URL(url); } catch { throw new WriteError(`not a git URL: '${url}'`); }
  if (u.protocol === "file:" && !opts.allowFile) throw new WriteError("file: URLs are refused (a local path is not a repo to import from the hub); the CLI takes them with --allow-file");
  if (!["https:", "ssh:", "git:", "file:"].includes(u.protocol)) throw new WriteError(`URL scheme ${u.protocol} is not allowed (https, ssh, git)`);
  if (u.password || (u.username && u.protocol !== "ssh:"))
    throw new WriteError("the URL carries credentials; use git's credential helper or an SSH key instead (no secrets in files)");
}

/** A repo id from the URL's last path part: "https://x/acme/Thermo-Alarm.git" -> "thermo-alarm". */
export function idFromUrl(url: string): string {
  const last = url.replace(/[/\\]+$/, "").split(/[/:\\]/).pop() ?? "";
  return last.replace(/\.git$/, "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "repo";
}

function git(args: string[], cwd: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, timeout: timeoutMs, maxBuffer: 10_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, _out, stderr) => (err ? reject(new WriteError(`git ${args[0]} failed: ${(stderr || err.message).trim().split("\n").slice(-3).join(" ")}`)) : resolve()));
  });
}

export async function importRepo(built: Built, input: ImportInput, opts: { timeoutMs?: number } = {}): Promise<ImportResult> {
  const url = String(input.url ?? "").trim();
  checkCloneUrl(url, { allowFile: input.allowFile === true });
  const branch = input.branch?.trim() || "main";
  if (!BRANCH.test(branch) || branch.startsWith("-")) throw new WriteError(`bad branch '${branch}'`);
  const id = input.id?.trim() || idFromUrl(url);
  if (!ID.test(id)) throw new WriteError(`bad repo id '${id}' (use [a-z0-9._-])`);
  if (reposOf(built).some((r) => r.id === id)) throw new WriteError(`repo id '${id}' is already in the workspace`);
  const rel = (input.path?.trim() || `repos/${id}`).replace(/\\/g, "/").replace(/\/+$/, "");
  if (path.isAbsolute(rel) || rel.split("/").includes("..") || rel === "" || rel === ".") throw new WriteError(`path '${rel}' must be inside the workspace`);
  const dir = path.resolve(built.root, rel);
  if (!dir.startsWith(built.root + path.sep)) throw new WriteError(`path '${rel}' must be inside the workspace`);
  if (fs.existsSync(dir)) throw new WriteError(`${rel} already exists`);

  fs.mkdirSync(path.dirname(dir), { recursive: true });
  try {
    await git(["clone", "--branch", branch, "--recurse-submodules", "--", url, dir], built.root, opts.timeoutMs ?? 600_000);
    if (!fs.existsSync(path.join(dir, MODULE_FILE))) throw new WriteError(`the repo has no ${MODULE_FILE} at its root; it is not a Dev Kit repo`);
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true }); // nothing half-imported stays behind
    throw e;
  }

  const wsFile = path.join(built.root, WORKSPACE_FILE);
  withWriteLock(built.root, () => {
  const doc = YAML.parseDocument(fs.readFileSync(wsFile, "utf8"));
  const entry = doc.createNode({ id, path: rel, url });
  entry.flow = true;
  const repos = doc.get("repos");
  if (YAML.isSeq(repos)) repos.add(entry);
  else doc.set("repos", doc.createNode([entry]));
  if (doc.errors.length) throw new WriteError(`${WORKSPACE_FILE} is not valid YAML; the clone stays in ${rel}, add it by hand`);
  safeWrite(built.root, wsFile, doc.toString({ lineWidth: 0 }));
  });

  const after = buildWorkspace(built.root);
  const info = after.loaded.repos.find((r) => r.id === id);
  const mods = Object.values(after.model.modules).filter((m) => m.repo === id).map((m) => m.id);
  const errors = after.model.diagnostics.filter((d) => d.level === "error" && d.module && mods.includes(d.module)).length;
  return { id, path: rel, url, branch, module: info?.module ?? "", modules: mods.length, errors };
}
