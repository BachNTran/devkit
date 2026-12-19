// Release report (TST-12, WI-0032): one document per release — every module in scope with its verification
// key, status, approval and evidence; for every env what the routine does (skip / run / attest) and why;
// test cases counted by type; and what still blocks the release (WRK-6). Pure: reads the model only.
import { scopeHash } from "./hash.ts";
import type { Model, ModuleView } from "./types.ts";

export type EnvAction = "skip" | "run" | "attest" | "none";
export interface ReportEnv {
  env: string; manual: boolean; status: string; key: string; identity?: Record<string, string>;
  action: EnvAction; reason: string;
  record?: { result: string; at: string; by: string; summary?: string; key: string };
}
export interface ReportModule {
  id: string; title: string; repo: string | null; hash: string; closure: string; status: string; approved: boolean;
  envs: ReportEnv[];
  tests: Record<string, { pass: number; fail: number; stale: number; "not-run": number }>; // by test kind
}
export interface ReleaseReport {
  devkit: 1; generatedAt: string;
  release: { id: string; title: string; status: string; repo: string | null; goal?: string; locked_at?: string; scopeOk: boolean };
  version?: string;
  items: { id: string; title: string; status: string; repo: string | null; touches: string[] }[];
  modules: ReportModule[];
  totals: { modules: number; verified: number; approved: number; envs: number; skip: number; run: number; attest: number };
  blockers: string[];
  ready: boolean;
}

function envAction(e: ModuleView["verify"][number]): { action: EnvAction; reason: string } {
  if (e.status === "verified") return { action: "skip", reason: "key unchanged, passing record" };
  const why = e.status === "stale" ? (e.why?.join("; ") || "key changed") : e.status === "failed" ? "last run failed" : "no record";
  if (e.manual) return { action: "attest", reason: `${why}; manual env: a human attests` };
  if (!e.run) return { action: "none", reason: `${why}; no run command` };
  return { action: "run", reason: why };
}

export function buildReport(model: Model, releaseId: string): ReleaseReport {
  const rel = model.work.releases.find((r) => r.id === releaseId);
  if (!rel) throw new Error(`unknown release '${releaseId}'`);
  const repo = rel.repo ?? null;
  const itemIds = new Set(Array.isArray(rel.items) ? rel.items : []);
  const items = model.work.items.filter((i) => itemIds.has(i.id) || i.release === rel.id)
    .map((i) => ({ id: i.id, title: i.title, status: i.status, repo: i.repo ?? null, touches: Array.isArray(i.touches) ? i.touches : [] }));
  const touched = new Set(items.flatMap((i) => i.touches));
  const inScope = Object.values(model.modules).filter((m) => m.id !== model.workspace.root && (repo === null || m.repo === repo || touched.has(m.id)));

  const modules: ReportModule[] = inScope.sort((a, b) => (a.id < b.id ? -1 : 1)).map((m) => {
    const tests: ReportModule["tests"] = {};
    for (const t of m.tests) {
      const k = t.kind ?? "unspecified";
      tests[k] ??= { pass: 0, fail: 0, stale: 0, "not-run": 0 };
      tests[k][t.result]++;
    }
    return {
      id: m.id, title: m.title, repo: m.repo, hash: m.hash, closure: m.closure, status: m.status, approved: m.approved, tests,
      envs: m.verify.map((e) => ({
        env: e.env, manual: !!e.manual, status: e.status, key: e.key, ...(e.identity ? { identity: e.identity } : {}),
        ...envAction(e), ...(e.record ? { record: e.record } : {}),
      })),
    };
  });

  const blockers: string[] = [];
  const scopeOk = rel.status === "planning" ? false : rel.scope_hash === scopeHash(Array.isArray(rel.items) ? rel.items : []);
  if (rel.status === "planning") blockers.push(`release ${rel.id} is still planning (lock its scope first, WRK-4)`);
  else if (!scopeOk) blockers.push(`release ${rel.id}: item list changed since it was locked`);
  for (const i of items) if (i.status !== "done") blockers.push(`${i.id} is ${i.status}`);
  for (const m of modules) {
    if (m.status !== "verified" && m.status !== "none") blockers.push(`${m.id} is ${m.status}`);
    if (!m.approved) blockers.push(`${m.id} is not approved`);
  }
  const envs = modules.flatMap((m) => m.envs);
  const count = (a: EnvAction) => envs.filter((e) => e.action === a).length;
  const repoView = model.workspace.repos.find((r) => r.id === repo);
  return {
    devkit: 1, generatedAt: model.generatedAt,
    release: { id: rel.id, title: rel.title, status: rel.status, repo, ...(rel.goal ? { goal: rel.goal } : {}), ...(rel.locked_at ? { locked_at: rel.locked_at } : {}), scopeOk },
    ...(repoView?.version ? { version: repoView.version } : {}),
    items, modules,
    totals: { modules: modules.length, verified: modules.filter((m) => m.status === "verified").length, approved: modules.filter((m) => m.approved).length,
      envs: envs.length, skip: count("skip"), run: count("run"), attest: count("attest") },
    blockers, ready: blockers.length === 0,
  };
}

const short = (h?: string) => (h ? h.replace(/^sha256:/, "").slice(0, 12) : "—");
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** The report as markdown (DOC rules: answer first — readiness and blockers, then the detail). */
export function renderReport(r: ReleaseReport): string {
  const L: string[] = [];
  L.push(`# Release report — ${r.release.id}: ${r.release.title}`, "");
  L.push(`${r.ready ? "**Ready to release.**" : `**Not ready: ${r.blockers.length} blocker(s).**`} ` +
    `${r.totals.verified}/${r.totals.modules} modules verified, ${r.totals.approved}/${r.totals.modules} approved. ` +
    `Envs: ${r.totals.skip} skipped (key unchanged), ${r.totals.run} to run, ${r.totals.attest} to attest.`, "");
  L.push(`Status \`${r.release.status}\`${r.release.repo ? ` · repo \`${r.release.repo}\`` : " · workspace"}${r.version ? ` · version ${r.version}` : ""} · generated ${r.generatedAt}`, "");
  if (r.release.goal) L.push(`Goal: ${r.release.goal}`, "");
  if (r.blockers.length) { L.push("## Blockers", ""); for (const b of r.blockers) L.push(`- ${b}`); L.push(""); }
  L.push("## Items", "", "| item | status | title |", "|---|---|---|");
  for (const i of r.items) L.push(`| ${i.id} | ${i.status} | ${cell(i.title)} |`);
  L.push("", "## Modules", "", "| module | status | approved | hash | tests by type |", "|---|---|---|---|---|");
  for (const m of r.modules) {
    const t = Object.entries(m.tests).map(([k, c]) => `${k}: ${c.pass} pass${c.fail ? `, ${c.fail} fail` : ""}${c.stale ? `, ${c.stale} stale` : ""}${c["not-run"] ? `, ${c["not-run"]} not run` : ""}`).join("; ") || "—";
    L.push(`| ${m.id} | ${m.status} | ${m.approved ? "yes" : "no"} | \`${short(m.hash)}\` | ${cell(t)} |`);
  }
  L.push("", "## Envs — what the routine does, and the evidence", "", "| module | env | action | why | key | evidence |", "|---|---|---|---|---|---|");
  for (const m of r.modules) for (const e of m.envs) {
    const ev = e.record ? `${e.record.result} by ${e.record.by} at ${e.record.at}${e.record.summary ? ` — ${e.record.summary}` : ""}` : "no record";
    L.push(`| ${m.id} | ${e.env}${e.manual ? " (manual)" : ""} | ${e.action} | ${cell(e.reason)} | \`${short(e.key)}\` | ${cell(ev)} |`);
  }
  L.push("");
  return L.join("\n");
}
