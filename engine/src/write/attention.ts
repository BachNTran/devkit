// The attention queue (WRK-15, WI-0045, SPEC §4.7): everything waiting on the owner, read from the
// stores that already exist — work item threads and statuses, module approvals, feedback, the inbox and
// chat — ranked and grouped by topic. Nothing here knows any project's content: a new item, module or
// thread of any repo shows up by its kind. Read-only.
import type { Built } from "../core/model.ts";
import type { WorkItem } from "../core/types.ts";
import { listChats, readChat } from "./chat.ts";
import { listInbox } from "./inbox.ts";

export type AttentionKind = "blocked" | "question" | "decision" | "review" | "approval" | "chat" | "unfiled" | "inbox" | "feedback";
/** Impact of each kind before the release bonus: what it holds up when left alone. */
export const ATTENTION_IMPACT: Record<AttentionKind, number> = { blocked: 5, question: 4, decision: 4, review: 3, approval: 3, chat: 2, unfiled: 2, inbox: 2, feedback: 1 };
export const ATTENTION_FORMULA =
  "rank = impact × urgency; impact = kind weight (blocked 5, question 4, decision 4, review 3, approval 3, chat 2, unfiled 2, inbox 2, feedback 1) " +
  "+ 1 when the linked item is in a locked or in_progress release; urgency = 1 + min(age in days, 14) / 7 (1 when the age is unknown)";

export interface AttentionSource { type: "item" | "module" | "inbox" | "chat" | "feedback"; id: string; module?: string; item?: string; agent?: string; entry?: number }
export interface AttentionEntry {
  kind: AttentionKind; title: string; topic: string;
  rank: number; impact: number; urgency: number;
  at: string | null; age: number | null;   // seconds since `at`
  source: AttentionSource; link: string;   // link: the API path that returns the source
}
export interface AttentionGroup { topic: string; rank: number; count: number; entries: AttentionEntry[] }

const DAY = 86_400_000;
/** Who counts as the owner in a thread or chat: `human`, `human:<name>`, `owner`. */
export const isOwner = (from: string | undefined) => /^(human|owner)(:|$)/.test(from ?? "");

export function attention(built: Built, opts: { now?: Date } = {}): { at: string; formula: string; total: number; groups: AttentionGroup[] } {
  const now = (opts.now ?? new Date()).getTime();
  const { items, releases } = built.model.work;
  const itemOf = new Map(items.map((i) => [i.id, i]));
  const active = new Set(releases.filter((r) => r.status === "locked" || r.status === "in_progress").map((r) => r.id));
  const out: AttentionEntry[] = [];
  const add = (kind: AttentionKind, title: string, at: string | undefined, source: AttentionSource, link: string, item?: WorkItem) => {
    const t = at ? Date.parse(at) : NaN;
    const age = Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 1000)) : null;
    const impact = ATTENTION_IMPACT[kind] + (item?.release && active.has(item.release) ? 1 : 0);
    const urgency = Math.round((1 + Math.min(age === null ? 0 : age * 1000 / DAY, 14) / 7) * 100) / 100;
    out.push({ kind, title, topic: item?.topic ?? "general", rank: Math.round(impact * urgency * 100) / 100, impact, urgency,
      at: Number.isFinite(t) ? new Date(t).toISOString() : null, age, source, link });
  };

  for (const it of items) {
    const link = `/api/work/${encodeURIComponent(it.id)}`;
    const thread = it.thread ?? [];
    const last = thread.at(-1)?.at;
    if (it.status === "blocked") add("blocked", `${it.id} is blocked: ${it.title}`, last, { type: "item", id: it.id, item: it.id }, link, it);
    if (it.status === "review") add("review", `${it.id} waits for review: ${it.title}`, last, { type: "item", id: it.id, item: it.id }, link, it);
    thread.forEach((e, i) => {
      if (isOwner(e.from)) return; // the owner's own questions wait on someone else
      if (e.kind === "question" && e.open !== false) add("question", `${it.id}: ${e.text}`, e.at, { type: "item", id: it.id, item: it.id, entry: i }, link, it);
      if (e.kind === "decision" && e.open === true) add("decision", `${it.id}: ${e.text}`, e.at, { type: "item", id: it.id, item: it.id, entry: i }, link, it);
    });
  }
  for (const m of Object.values(built.model.modules))
    if (m.status === "verified" && !m.approved)
      add("approval", `${m.id} is verified and waits for approval`, m.verify.map((v) => v.record?.at).filter(Boolean).sort().at(-1),
        { type: "module", id: m.id, module: m.id }, `/api/modules/${encodeURIComponent(m.id)}`);
  for (const f of built.model.feedback)
    if (f.status === "open")
      add("feedback", `${f.module}: ${f.text}`, f.at, { type: "feedback", id: f.id, module: f.module }, `/api/modules/${encodeURIComponent(f.module)}`);
  for (const e of listInbox(built, "new")) {
    const item = e.targets?.map((t) => t.item && itemOf.get(t.item)).find(Boolean) || undefined;
    add("inbox", `Unfiled note: ${e.text}`, e.at, { type: "inbox", id: e.id, ...(item ? { item: item.id } : {}) }, "/api/inbox?status=new", item);
  }
  for (const c of listChats(built))
    if (c.unread.human > 0 && c.last) {
      const item = c.last.item ? itemOf.get(c.last.item) : undefined;
      add("chat", `${c.unread.human} unread from ${c.agent}`, c.last.at, { type: "chat", id: c.agent, agent: c.agent, ...(item ? { item: item.id } : {}) },
        `/api/chat/${encodeURIComponent(c.agent)}`, item);
    }
  // WRK-20: an owner chat message with no item made from it and no agent answer after it has gone nowhere yet
  for (const c of listChats(built)) {
    const msgs = readChat(built, c.agent).messages;
    for (const m of msgs) {
      if (m.from !== "human" || built.model.work.sources[`chat:${c.agent}#${m.id}`] || msgs.some((x) => x.from === "agent" && x.id > m.id)) continue;
      const item = m.item ? itemOf.get(m.item) : undefined;
      add("unfiled", `No item or answer yet: ${m.text || "(attachment)"}`, m.at,
        { type: "chat", id: c.agent, agent: c.agent, entry: m.id, ...(item ? { item: item.id } : {}) }, `/api/chat/${encodeURIComponent(c.agent)}`, item);
    }
  }

  const byTopic = new Map<string, AttentionEntry[]>();
  for (const e of out) byTopic.set(e.topic, [...(byTopic.get(e.topic) ?? []), e]);
  const groups = [...byTopic].map(([topic, entries]) => {
    entries.sort((a, b) => b.rank - a.rank || (a.at ?? "").localeCompare(b.at ?? ""));
    return { topic, rank: entries[0]!.rank, count: entries.length, entries };
  }).sort((a, b) => b.rank - a.rank || a.topic.localeCompare(b.topic));
  return { at: new Date(now).toISOString(), formula: ATTENTION_FORMULA, total: out.length, groups };
}
