// Runs verify envs (cwd = module dir, through the shell), parses `DEVKIT-TC <ID> PASS|FAIL`
// lines and appends a traveler record bound to the module's current closure.
// No-retest rule (MOD-8): an env that is already `verified` for its current verification key (closure +
// env identity) is skipped; a record stores the key and the identity it ran with.
import { moduleFiles } from "../core/access.ts";
import { spawn } from "node:child_process";
import { buildWorkspace, type Built } from "../core/model.ts";
import type { TravelerRecord } from "../core/types.ts";
import { WriteError } from "./files.ts";
import { updateTraveler } from "./traveler.ts";

export interface VerifyOutcome {
  module: string; env: string;
  outcome: "skipped" | "pass" | "fail" | "manual" | "changed";   // changed: files moved during the run, nothing recorded
  reason?: string; why?: string[]; summary?: string; cases?: Record<string, "pass" | "fail">; exitCode?: number; output?: string;
}
export interface VerifyOptions {
  env?: string; force?: boolean; timeoutMs?: number;
  onOutput?: (chunk: string) => void; now?: () => Date;
}

const TC_LINE = /^\s*DEVKIT-TC\s+(\S+)\s+(PASS|FAIL)\b/;

export function parseCases(stdout: string): Record<string, "pass" | "fail"> {
  const cases: Record<string, "pass" | "fail"> = {};
  for (const line of stdout.split(/\r?\n/)) {
    const m = TC_LINE.exec(line);
    if (m?.[1]) cases[m[1]] = cases[m[1]] === "fail" || m[2] === "FAIL" ? "fail" : "pass"; // any FAIL wins
  }
  return cases;
}

export async function verifyModule(built: Built, moduleId: string, opts: VerifyOptions = {}): Promise<VerifyOutcome[]> {
  const v = built.model.modules[moduleId];
  const m = moduleFiles(built, moduleId);
  if (!v || !m) throw new WriteError(`unknown module '${moduleId}'`);
  const envs = v.verify.filter((e) => !opts.env || e.env === opts.env);
  if (opts.env && envs.length === 0) throw new WriteError(`module ${moduleId} has no verify env '${opts.env}'`);
  const out: VerifyOutcome[] = [];
  for (const e of envs) {
    if (e.manual) { out.push({ module: moduleId, env: e.env, outcome: "manual", reason: "manual env: record it with --attest" }); continue; }
    if (e.status === "verified" && !opts.force) { out.push({ module: moduleId, env: e.env, outcome: "skipped", reason: "unchanged" }); continue; }
    const why = e.status === "stale" ? e.why : e.status === "unverified" ? ["no record"] : e.status === "failed" ? ["last run failed"] : ["--force"];
    if (!e.run) { out.push({ module: moduleId, env: e.env, outcome: "skipped", reason: "no run command" }); continue; }
    const expected = v.tests.filter((t) => t.env === e.env).map((t) => t.id);
    const { code, stdout, output } = await run(e.run, m.dir, { DEVKIT_MODULE: moduleId, DEVKIT_ENV: e.env, DEVKIT_ROOT: built.root }, opts);
    // re-hash after the run: a file edited while it ran was tested, but not as the closure we would record
    const now = buildWorkspace(built.root).model.modules[moduleId]?.verify.find((x) => x.env === e.env);
    if (!now || now.key !== e.key) {
      out.push({ module: moduleId, env: e.env, outcome: "changed", reason: "files changed during the run; nothing recorded, run it again", exitCode: code, output: output.slice(-OUTPUT_KEEP) });
      continue;
    }
    const cases = parseCases(stdout);
    const ids = Object.keys(cases);
    const failed = ids.filter((id) => cases[id] === "fail");
    const missing = expected.filter((id) => !(id in cases));
    // a run that reports no case proves nothing: never a pass
    const result: "pass" | "fail" = code === 0 && failed.length === 0 && ids.length > 0 ? "pass" : "fail";
    const summary = (ids.length === 0 ? "no cases reported (expected DEVKIT-TC <id> PASS|FAIL lines)" : `${ids.length - failed.length}/${ids.length} cases pass`) + (missing.length ? `, ${missing.length} planned not reported` : "") + (code !== 0 ? `, exit ${code}` : "");
    const record: TravelerRecord = {
      env: e.env, result, closure: v.closure, ...keyed(e), at: (opts.now?.() ?? new Date()).toISOString(), by: "engine", summary, cases,
    };
    updateTraveler(built, m, (t) => t.records!.push(record));
    out.push({ module: moduleId, env: e.env, outcome: result, ...(why ? { why } : {}), summary, cases, exitCode: code, output: output.slice(-OUTPUT_KEEP) });
  }
  return out;
}

/**
 * Record the result of a manual env (e.g. on-target procedure) for the current closure.
 * Recorded as agent-attested (`agent:<name>`): without the hub passcode nobody can show a human ran it (WAY-23).
 */
export function attest(built: Built, moduleId: string, env: string,
  a: { by: string; result: "pass" | "fail"; summary?: string; cases?: Record<string, "pass" | "fail">; now?: Date }): TravelerRecord {
  const v = built.model.modules[moduleId];
  const m = moduleFiles(built, moduleId);
  if (!v || !m) throw new WriteError(`unknown module '${moduleId}'`);
  const e = v.verify.find((x) => x.env === env);
  if (!e) throw new WriteError(`module ${moduleId} has no verify env '${env}'`);
  const name = a.by?.trim();
  if (!name) throw new WriteError("attest needs --by <name>");
  if (/^(human|owner)(:|$)/i.test(name))
    throw new WriteError(`attest records an agent attestation; --by '${name}' claims a human, which only the hub passcode can show (WAY-23)`);
  if (a.result !== "pass" && a.result !== "fail") throw new WriteError("attest needs --result pass|fail");
  const record: TravelerRecord = {
    env, result: a.result, closure: v.closure, ...keyed(e), at: (a.now ?? new Date()).toISOString(), by: name.startsWith("agent:") ? name : `agent:${name}`,
    ...(a.summary ? { summary: a.summary } : {}), ...(a.cases ? { cases: a.cases } : {}),
  };
  updateTraveler(built, m, (t) => t.records!.push(record));
  return record;
}

/** The key and identity to store: only when the env has an identity (else the closure is the key, as before). */
function keyed(e: Built["model"]["modules"][string]["verify"][number]): Pick<TravelerRecord, "key" | "identity"> {
  return e.identity ? { key: e.key, identity: e.identity } : {};
}

/** Output kept per run (the tail); case lines are collected separately, so the cap never loses a result. */
export const OUTPUT_KEEP = 64_000;

function run(cmd: string, cwd: string, env: Record<string, string>, opts: VerifyOptions): Promise<{ code: number; stdout: string; output: string }> {
  return new Promise((resolve) => {
    // own process group (detached), so a timeout kills the shell and everything it started
    const child = spawn(cmd, { cwd, shell: true, detached: true, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let tcLines = "";
    let partial = "";
    let output = "";
    const keep = (s: string) => { output += s; if (output.length > 2 * OUTPUT_KEEP) output = output.slice(-OUTPUT_KEEP); };
    const killGroup = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { try { child.kill("SIGKILL"); } catch { /* gone */ } } };
    const timer = setTimeout(() => { keep("\n[devkit] timeout, killing the run and its children\n"); killGroup(); }, opts.timeoutMs ?? 15 * 60_000);
    child.stdout.on("data", (d: Buffer) => {
      const s = d.toString();
      keep(s); opts.onOutput?.(s);
      const lines = (partial + s).split(/\r?\n/);
      partial = lines.pop() ?? "";
      for (const l of lines) if (TC_LINE.test(l)) tcLines += l + "\n";
      if (partial.length > OUTPUT_KEEP) partial = ""; // a line that long is not a case line
    });
    child.stderr.on("data", (d: Buffer) => { const s = d.toString(); keep(s); opts.onOutput?.(s); });
    child.on("error", (err) => { keep(`\n[devkit] ${err.message}\n`); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (TC_LINE.test(partial)) tcLines += partial + "\n";
      killGroup(); // nothing it started outlives the run
      resolve({ code: code ?? 1, stdout: tcLines, output: output.slice(-OUTPUT_KEEP) });
    });
  });
}
