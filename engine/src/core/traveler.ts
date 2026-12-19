// Trust rules (SPEC §2.4): env status, module status, test results and block review state.
import { recordKey } from "./identity.ts";
import type { Approval, EnvStatus, ModuleStatus, NodeView, SinceApproval, TestResult, TravelerFile, TravelerRecord } from "./types.ts";

/** Latest record per env = the last one in file order (the engine only appends). */
export function latestRecord(t: TravelerFile | undefined, env: string): TravelerRecord | undefined {
  const recs = Array.isArray(t?.records) ? t!.records : [];
  for (let i = recs.length - 1; i >= 0; i--) if (recs[i]?.env === env) return recs[i];
  return undefined;
}

/** `key` is the verification key (closure, or closure + env identity, MOD-8); a record matches when its key does. */
export function envStatus(rec: TravelerRecord | undefined, key: string): EnvStatus {
  if (!rec) return "unverified";
  if (recordKey(rec) !== key) return "stale";
  return rec.result === "pass" ? "verified" : "failed";
}

export function moduleStatus(envs: EnvStatus[]): ModuleStatus {
  if (envs.length === 0) return "none";
  if (envs.every((s) => s === "verified")) return "verified";
  if (envs.includes("failed")) return "failed";
  if (envs.includes("stale")) return "stale";
  if (envs.includes("verified")) return "partial"; // the rest are unverified
  return "unverified";
}

/**
 * Per-case result from the latest record of the test's env. A record without `cases`
 * (e.g. a manual attestation) applies its overall result to every case of that env.
 */
export function testResult(rec: TravelerRecord | undefined, caseId: string, key: string): TestResult {
  if (!rec) return "not-run";
  const r = rec.cases ? rec.cases[caseId] : rec.result;
  if (r !== "pass" && r !== "fail") return "not-run";
  return recordKey(rec) === key ? r : "stale";
}

export const nodeScope = (facetId: string, nodeId: string): string => `facet:${facetId}#${nodeId}`;

export function approvals(t: TravelerFile | undefined): Approval[] {
  return Array.isArray(t?.approvals) ? t!.approvals : [];
}

export function moduleApproved(t: TravelerFile | undefined, hash: string): boolean {
  return approvals(t).some((a) => a.scope === "module" && a.hash === hash);
}

export function nodeReview(t: TravelerFile | undefined, facetId: string, nodeId: string, hash: string): NodeView["review"] {
  const scope = nodeScope(facetId, nodeId);
  const mine = approvals(t).filter((a) => a.scope === scope);
  if (mine.some((a) => a.hash === hash)) return "approved";
  return mine.length ? "changed" : "new";
}

/** The module-scope approval in force (the engine keeps one per scope), if any. */
export function moduleApproval(t: TravelerFile | undefined): Approval | undefined {
  const mine = approvals(t).filter((a) => a.scope === "module");
  return mine[mine.length - 1];
}

/** Files added, modified or removed since the last module approval. Null when there is no approval with a file record. */
export function sinceApproval(t: TravelerFile | undefined, artifacts: { path: string; sha256: string }[]): SinceApproval | null {
  const a = moduleApproval(t);
  if (!a?.files || typeof a.files !== "object") return null;
  const now = new Map(artifacts.map((x) => [x.path, x.sha256]));
  const changed: SinceApproval["changed"] = [];
  for (const [p, h] of now) {
    const was = a.files[p];
    if (was === undefined) changed.push({ path: p, change: "added" });
    else if (was !== h) changed.push({ path: p, change: "modified" });
  }
  for (const p of Object.keys(a.files)) if (!now.has(p)) changed.push({ path: p, change: "removed" });
  changed.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return { at: a.at, by: a.by, changed };
}
