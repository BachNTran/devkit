// Run-checks requests (SPEC §4.12, WI-0076): the owner asks from the hub, the director runs the checks
// (tools/check.sh) and reports the result. One file per request, <records dir>/checks/CR-<yyyymmdd>-<4 hex>.yaml
// (records, §1.4: never hashed, never on main). The engine never runs the checks itself, and an agent never asks for
// them in the owner's name: the HTTP route takes requests from the hub's own origin only.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { Built } from "../core/model.ts";
import { LIMITS } from "./limits.ts";
import { safeWrite, withWriteLock, WriteError } from "./files.ts";
import { openRecords, recordsDir } from "./records.ts";

export type ChecksResult = "pass" | "fail";
export interface ChecksRequest {
  devkit: 1; id: string; at: string; by: "human"; status: "pending" | "done";
  module?: string; facet?: string;
  done?: { at: string; by: string; result: ChecksResult; summary?: string };
}
export interface ChecksFeed { at: string; pending: ChecksRequest[]; last: ChecksRequest | null }

const ID = /^CR-[0-9]{8}-[0-9a-f]{4}$/;
export const checksDir = (built: Built): string => path.join(recordsDir(built), "checks");

/** Every request, oldest first; `status` filters. Unreadable files are skipped. */
export function listChecks(built: Built, status?: "pending" | "done"): ChecksRequest[] {
  const dir = checksDir(built);
  if (!fs.existsSync(dir)) return [];
  const out: ChecksRequest[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".yaml") && ID.test(x.slice(0, -5)))) {
    try {
      const r = YAML.parse(fs.readFileSync(path.join(dir, f), "utf8")) as ChecksRequest;
      if (r && typeof r.id === "string" && (!status || r.status === status)) out.push(r);
    } catch { /* broken file: skipped */ }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/** What the hub shows: the requests waiting for the director, and the last one it reported (newest result). */
export function checksFeed(built: Built, now = new Date()): ChecksFeed {
  const done = listChecks(built, "done").sort((a, b) => (a.done?.at ?? "").localeCompare(b.done?.at ?? ""));
  return { at: now.toISOString(), pending: listChecks(built, "pending"), last: done.at(-1) ?? null };
}

/** The owner asks for a checks run. While one is pending, asking again returns it (`queued: false`), never a second. */
export function requestChecks(built: Built, input: { module?: string; facet?: string; now?: Date } = {}): { request: ChecksRequest; queued: boolean } {
  return withWriteLock(built.root, () => {
    const mod = input.module ? built.model.modules[input.module] : undefined;
    if (input.module && !mod) throw new WriteError(`unknown module '${input.module}'`);
    if (input.facet && !mod?.facets.some((f) => f.id === input.facet)) throw new WriteError(`unknown facet '${input.facet}'${mod ? ` in ${mod.id}` : ""}`);
    const waiting = listChecks(built, "pending")[0];
    if (waiting) return { request: waiting, queued: false };
    const now = input.now ?? new Date();
    const dir = checksDir(built);
    let id: string;
    do id = `CR-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex")}`;
    while (fs.existsSync(path.join(dir, `${id}.yaml`)));
    const request: ChecksRequest = {
      devkit: 1, id, at: now.toISOString(), by: "human", status: "pending",
      ...(input.module ? { module: input.module } : {}), ...(input.facet ? { facet: input.facet } : {}),
    };
    safeWrite(openRecords(built), path.join(dir, `${id}.yaml`), YAML.stringify(request, { lineWidth: 0 }));
    return { request, queued: true };
  });
}

/** The director reports a run: the request is done with its result. A request reported once stays as it is. */
export function finishChecks(built: Built, input: { id: string; result: string; summary?: string; by?: string; now?: Date }): ChecksRequest {
  if (input.result !== "pass" && input.result !== "fail") throw new WriteError("--result must be pass or fail");
  const summary = input.summary?.trim() ?? "";
  if (summary.length > LIMITS.text) throw new WriteError(`summary is over ${LIMITS.text} characters`);
  const by = input.by?.trim() || "agent";
  if (by.length > LIMITS.name) throw new WriteError(`by is over ${LIMITS.name} characters`);
  return withWriteLock(built.root, () => {
    const file = path.join(checksDir(built), `${input.id}.yaml`);
    if (!ID.test(input.id) || !fs.existsSync(file)) throw new WriteError(`no checks request '${input.id}'`);
    const r = YAML.parse(fs.readFileSync(file, "utf8")) as ChecksRequest;
    if (r.status === "done") throw new WriteError(`checks request '${input.id}' is already reported (${r.done?.result})`);
    r.status = "done";
    r.done = { at: (input.now ?? new Date()).toISOString(), by, result: input.result as ChecksResult, ...(summary ? { summary } : {}) };
    safeWrite(recordsDir(built), file, YAML.stringify(r, { lineWidth: 0 }));
    return r;
  });
}
