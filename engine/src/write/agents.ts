// Live agent status (WRK-14, WI-0043, SPEC §4.5): one file per agent, <records dir>/agents/<id>.yaml.
// Records (LAY-12): never hashed, never a work item, never on main. Agents (or the director for them) post
// through the engine — `devkit agent`, MCP `devkit_agent`, POST /api/agents — and the hub reads
// GET /api/agents (plus the SSE `agents` event). An agent that is not done and has not reported for
// 15 minutes is shown as stale.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { Built } from "../core/model.ts";
import { safeWrite, WriteError, withWriteLock } from "./files.ts";
import { openRecords, recordsDir } from "./records.ts";

export type AgentState = "running" | "waiting" | "done";
export const AGENT_STATES: AgentState[] = ["running", "waiting", "done"];
export const AGENT_STALE_MS = 15 * 60_000;
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const LOG_MAX = 20;

export interface AgentStatus {
  devkit: 1; id: string; role?: string; item?: string; release?: string; doing?: string;
  state: AgentState; started: string; updated: string;
  log?: { at: string; state: AgentState; doing?: string }[];   // last 20 reports, oldest first
}
export type ActivityKind = "step" | "read" | "run" | "spawn" | "done";
export const ACTIVITY_KINDS: ActivityKind[] = ["step", "read", "run", "spawn", "done"];
export const AGENT_ONLINE_MS = 90_000;
const ACTIVITY_MAX = 200, ACTIVITY_FEED = 20, ACTIVITY_TEXT = 500;
export interface Activity { at: string; text: string; kind: ActivityKind }
export interface AgentView extends AgentStatus { stale: boolean; online: boolean; activity: Activity[] }
export interface AgentInput { id: string; role?: string; item?: string; release?: string; doing?: string; state?: AgentState; now?: Date }

export function agentsDir(built: Built): string {
  return path.join(recordsDir(built), "agents");
}

/** Create or update an agent's status. A new agent needs nothing but an id; `item` fills `release` from the item. */
function postAgentUnlocked(built: Built, input: AgentInput): AgentStatus {
  const id = String(input.id ?? "").trim();
  if (!ID.test(id)) throw new WriteError(`bad agent id '${id}' (use [a-z0-9._-], up to 64)`);
  if (input.state !== undefined && !AGENT_STATES.includes(input.state)) throw new WriteError(`state must be running, waiting or done`);
  for (const k of ["role", "item", "release", "doing"] as const)
    if (input[k] !== undefined && (typeof input[k] !== "string" || input[k]!.length > (k === "doing" ? 500 : 100))) throw new WriteError(`bad ${k}`);
  const items = built.model.work.items;
  if (input.item && !items.some((i) => i.id === input.item)) throw new WriteError(`unknown work item '${input.item}'`);
  if (input.release && !built.model.work.releases.some((r) => r.id === input.release)) throw new WriteError(`unknown release '${input.release}'`);

  const dir = agentsDir(built);
  const file = path.join(dir, `${id}.yaml`);
  const now = (input.now ?? new Date()).toISOString();
  const old = readOne(file);
  const a: AgentStatus = old ?? { devkit: 1, id, state: "running", started: now, updated: now };
  for (const k of ["role", "item", "release", "doing"] as const) if (input[k] !== undefined) a[k] = input[k]!.trim() || undefined;
  if (input.item && input.release === undefined) a.release = items.find((i) => i.id === input.item)?.release ?? a.release;
  if (input.state) a.state = input.state;
  if (old && old.state === "done" && !input.state) a.state = "running"; // reporting again means working again
  a.updated = now;
  a.log = [...(a.log ?? []), { at: now, state: a.state, ...(a.doing ? { doing: a.doing } : {}) }].slice(-LOG_MAX);
  const clean = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) as unknown as AgentStatus;
  openRecords(built);
  fs.mkdirSync(dir, { recursive: true });
  safeWrite(dir, file, YAML.stringify(clean, { lineWidth: 0 }));
  return clean;
}

/** Activity log: <id>.log.json beside the status file, a JSON array of the last 200 entries (runtime, never hashed). */
function readActivity(dir: string, id: string): Activity[] {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(dir, `${id}.log.json`), "utf8"));
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}

/** Append one activity entry and count it as a sign of life (`updated`); creates the agent when it is new. */
export function logAgent(built: Built, input: { id: string; text: string; kind?: ActivityKind; now?: Date }): Activity {
  return withWriteLock(built.root, () => {
    const id = String(input.id ?? "").trim();
    if (!ID.test(id)) throw new WriteError(`bad agent id '${id}' (use [a-z0-9._-], up to 64)`);
    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (!text || text.length > ACTIVITY_TEXT) throw new WriteError(`activity text must be 1-${ACTIVITY_TEXT} characters`);
    const kind = input.kind ?? "step";
    if (!ACTIVITY_KINDS.includes(kind)) throw new WriteError(`kind must be ${ACTIVITY_KINDS.join(", ")}`);
    const dir = agentsDir(built);
    const entry: Activity = { at: (input.now ?? new Date()).toISOString(), text, kind };
    touchUnlocked(built, id, input.now);
    safeWrite(dir, path.join(dir, `${id}.log.json`), JSON.stringify([...readActivity(dir, id), entry].slice(-ACTIVITY_MAX)));
    return entry;
  });
}

/** Heartbeat: set `updated` only (state, doing and report log stay); a new agent starts running. */
function touchUnlocked(built: Built, id: string, now = new Date()): AgentStatus {
  if (!ID.test(id)) throw new WriteError(`bad agent id '${id}' (use [a-z0-9._-], up to 64)`);
  const dir = agentsDir(built);
  const file = path.join(dir, `${id}.yaml`);
  const at = now.toISOString();
  const a = readOne(file) ?? { devkit: 1 as const, id, state: "running" as AgentState, started: at, updated: at };
  a.updated = at;
  openRecords(built);
  fs.mkdirSync(dir, { recursive: true });
  safeWrite(dir, file, YAML.stringify(a, { lineWidth: 0 }));
  return a;
}
export function beatAgent(built: Built, id: string, now?: Date): AgentStatus {
  return withWriteLock(built.root, () => touchUnlocked(built, String(id ?? "").trim(), now));
}

function readOne(file: string): AgentStatus | undefined {
  try {
    const a = YAML.parse(fs.readFileSync(file, "utf8")) as AgentStatus;
    return a && typeof a.id === "string" && AGENT_STATES.includes(a.state) ? a : undefined;
  } catch { return undefined; }
}

/** Every agent, most recently updated first, with `stale` set (not done, no report for 15 minutes). */
export function listAgents(built: Built, opts: { now?: Date; all?: boolean } = {}): AgentView[] {
  const dir = agentsDir(built);
  if (!fs.existsSync(dir)) return [];
  const now = (opts.now ?? new Date()).getTime();
  const out: AgentView[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => /\.ya?ml$/.test(x))) {
    const a = readOne(path.join(dir, f));
    if (!a) continue;
    out.push({ ...a, stale: a.state !== "done" && now - Date.parse(a.updated) > AGENT_STALE_MS,
      online: now - Date.parse(a.updated) <= AGENT_ONLINE_MS, activity: readActivity(dir, a.id).slice(-ACTIVITY_FEED) });
  }
  return out.sort((x, y) => y.updated.localeCompare(x.updated) || x.id.localeCompare(y.id));
}

/** What the hub shows: the agents, and the releases being worked on (an active agent's release, or in_progress). */
export function agentsFeed(built: Built, opts: { now?: Date } = {}) {
  const agents = listAgents(built, opts);
  const active = new Set(agents.filter((a) => a.state !== "done" && a.release).map((a) => a.release!));
  for (const r of built.model.work.releases) if (r.status === "in_progress") active.add(r.id);
  const releases = built.model.work.releases.filter((r) => active.has(r.id)).map((r) => {
    const items = built.model.work.items.filter((i) => i.release === r.id);
    return { id: r.id, title: r.title, status: r.status, repo: r.repo ?? null, items: items.length, done: items.filter((i) => i.status === "done").length };
  });
  return { at: (opts.now ?? new Date()).toISOString(), agents, releases };
}

/** postAgent under the workspace write lock (D-109, WI-0036). */
export function postAgent(built: Built, input: AgentInput): AgentStatus {
  return withWriteLock(built.root, () => postAgentUnlocked(built, input));
}
