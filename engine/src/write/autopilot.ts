// Autopilot state (WAY-22, WI-0074, SPEC §4.11): one small file in the records layer that says whether the
// director has work it can do now — run status, the active releases' items in progress and blocked, open
// owner questions, the owner's latest word, the last agent activity, finished and stale agents. A watchdog
// (tools/watchdog.sh) reads only this file, so the director never re-reads its context to learn that
// nothing changed. Built from the stores that already exist; writes only <records dir>/autopilot/state.json.
import fs from "node:fs";
import path from "node:path";
import type { Built } from "../core/model.ts";
import { listAgents } from "./agents.ts";
import { attention, isOwner } from "./attention.ts";
import { listChats, readChat } from "./chat.ts";
import { json, safeWrite } from "./files.ts";
import { listInbox } from "./inbox.ts";
import { openRecords, recordsDir } from "./records.ts";

export type RunStatus = "running" | "stale" | "waiting" | "idle";
export interface AutopilotState {
  devkit: 1; at: string;
  status: RunStatus;              // running: an agent reports; stale: every unfinished agent is silent 15 min; waiting: on the owner; idle
  summary: string;                // the one line `devkit autopilot state` prints
  releases: { id: string; title: string; status: string; items: number; done: number; inProgress: string[]; blocked: string[] }[];
  questions: { kind: "question" | "decision"; item: string; entry: number; at: string | null; text: string }[];
  owner: { at: string; what: string } | null;            // the owner's latest word: a thread entry, chat message or inbox note
  activity: { agent: string; at: string; doing?: string } | null;  // the agent that reported last
  finished: { id: string; at: string }[];                // agents done, newest first (last 10)
  stale: string[];                                       // unfinished agents with no report for 15 minutes
}

export const autopilotFile = (built: Built): string => path.join(recordsDir(built), "autopilot", "state.json");

export function autopilotState(built: Built, opts: { now?: Date } = {}): AutopilotState {
  const now = opts.now ?? new Date();
  const { items, releases } = built.model.work;
  const active = releases.filter((r) => r.status === "locked" || r.status === "in_progress").map((r) => {
    const its = items.filter((i) => i.release === r.id);
    const ids = (s: string) => its.filter((i) => i.status === s).map((i) => i.id);
    return { id: r.id, title: r.title, status: r.status, items: its.length, done: ids("done").length, inProgress: ids("in_progress"), blocked: ids("blocked") };
  });
  const questions = attention(built, { now }).groups.flatMap((g) => g.entries)
    .filter((e) => e.kind === "question" || e.kind === "decision")
    .map((e) => ({ kind: e.kind as "question" | "decision", item: e.source.id, entry: e.source.entry ?? 0, at: e.at, text: e.title }))
    .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? "") || a.item.localeCompare(b.item));

  let owner: AutopilotState["owner"] = null;
  const said = (at: string | undefined, what: string) => { if (at && (!owner || at > owner.at)) owner = { at, what }; };
  for (const it of items) for (const e of it.thread ?? []) if (isOwner(e.from)) said(e.at, `${it.id} ${e.kind}`);
  for (const c of listChats(built)) for (const m of readChat(built, c.agent).messages) if (m.from === "human") said(m.at, `chat ${c.agent}#${m.id}`);
  for (const e of listInbox(built, "all")) said(e.at, `inbox ${e.id}`);

  const agents = listAgents(built, { now });
  const open = agents.filter((a) => a.state !== "done");
  const stale = open.filter((a) => a.stale).map((a) => a.id).sort();
  const last = agents[0]; // most recently updated first
  const status: RunStatus = open.some((a) => !a.stale) ? "running" : stale.length ? "stale"
    : questions.length || active.some((r) => r.blocked.length) ? "waiting" : "idle";
  const state: AutopilotState = {
    devkit: 1, at: now.toISOString(), status, summary: "", releases: active, questions, owner,
    activity: last ? { agent: last.id, at: last.updated, ...(last.doing ? { doing: last.doing } : {}) } : null,
    finished: agents.filter((a) => a.state === "done").slice(0, 10).map((a) => ({ id: a.id, at: a.updated })),
    stale,
  };
  state.summary = summaryLine(state, now);
  return state;
}

/** `autopilot running · REL-13 2 in progress, 1 blocked · 1 open question · last: engine-worker 3 min ago · stale: none` (releases with
 * nothing in progress or blocked are left out of the line). */
export function summaryLine(s: AutopilotState, now: Date): string {
  const ago = (at: string) => { const m = Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 60_000)); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
  // only releases with work moving or stuck: a locked release nobody works on stays in `releases`, not in the line
  const rel = s.releases.filter((r) => r.inProgress.length || r.blocked.length)
    .map((r) => `${r.id} ${r.inProgress.length} in progress, ${r.blocked.length} blocked`).join("; ") || "nothing in progress";
  const q = `${s.questions.length} open question${s.questions.length === 1 ? "" : "s"}`;
  const last = s.activity ? `last: ${s.activity.agent} ${ago(s.activity.at)}` : "last: no agent";
  return `autopilot ${s.status} · ${rel} · ${q} · ${last} · stale: ${s.stale.join(", ") || "none"}`;
}

/** Compute the state and write it to <records dir>/autopilot/state.json (records, LAY-12: never hashed, never on main). */
export function writeAutopilotState(built: Built, opts: { now?: Date } = {}): { file: string; state: AutopilotState } {
  const state = autopilotState(built, opts);
  const file = autopilotFile(built);
  openRecords(built);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  safeWrite(recordsDir(built), file, json(state));
  return { file, state };
}
