// Usage and cost (WRK-17, WRK-19, WI-0047, WI-0055, SPEC §4.9): token usage read from Claude Code session
// logs (<logs>/<project>/**/*.jsonl, `message.usage` per assistant message), attributed to work items and
// releases through the agent status store (§4.5), priced with the workspace's rates table. Read-only on the
// logs; only numbers and ids are taken from them, never message content.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { workspaceWorkDir } from "../core/access.ts";
import type { Built } from "../core/model.ts";
import { listAgents } from "./agents.ts";
import { readYamlFile, WriteError } from "./files.ts";

export const TOKEN_TYPES = ["input", "output", "cache_write", "cache_read"] as const;
export type TokenType = (typeof TOKEN_TYPES)[number];
type Tokens = Record<TokenType, number>;
/** One assistant message: who (session; a sidechain is a subagent), when, which model, how many tokens. */
export interface UsageRow { at: string; session: string; sidechain: boolean; model: string; tokens: Tokens }
/** USD per million tokens of each type, in force from `from` (YYYY-MM-DD); `model` may end in `*`. null = not known. */
export type Rate = { model: string; from: string } & Partial<Record<TokenType, number | null>>;
export interface UsageConfig { logs?: string; projects?: string[]; rates?: Rate[] }
export interface Tally { messages: number; tokens: Tokens; cost: number; unpriced: number } // unpriced: messages with no full rate
export type Role = "director" | "agent";

const DAY = 86_400_000;
const zero = (): Tokens => ({ input: 0, output: 0, cache_write: 0, cache_read: 0 });
const tally = (): Tally => ({ messages: 0, tokens: zero(), cost: 0, unpriced: 0 });
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

export function usageConfigFile(built: Built): string {
  return path.join(workspaceWorkDir(built) ?? path.join(built.root, "work"), "usage.yaml");
}

/** The workspace's usage.yaml (optional); a broken one is an error, never silently "no rates". */
export function readUsageConfig(built: Built): UsageConfig {
  const file = usageConfigFile(built);
  const c = readYamlFile<UsageConfig>(file, path.relative(built.root, file)) ?? {};
  const bad = (why: string) => new WriteError(`${path.relative(built.root, file)}: ${why}`);
  if (c.logs !== undefined && typeof c.logs !== "string") throw bad("logs must be a path");
  if (c.projects !== undefined && !(Array.isArray(c.projects) && c.projects.every((p) => typeof p === "string"))) throw bad("projects must be a list of names");
  if (c.rates !== undefined && !Array.isArray(c.rates)) throw bad("rates must be a list");
  (c.rates ?? []).forEach((r, i) => {
    if (!r || typeof r.model !== "string" || !r.model) throw bad(`rates[${i}] needs a model`);
    if (typeof r.from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.from)) throw bad(`rates[${i}].from must be YYYY-MM-DD`);
    for (const t of TOKEN_TYPES) if (r[t] != null && !(typeof r[t] === "number" && r[t]! >= 0)) throw bad(`rates[${i}].${t} must be a number >= 0 or null`);
  });
  return c;
}

// parsed rows per log file, kept while the file's size and mtime stay the same
const CACHE = new Map<string, { mtime: number; size: number; rows: UsageRow[] }>();

/** The usage rows of one log file. Lines without usage, broken lines and all-zero rows are skipped. */
export function rowsOfLog(file: string): UsageRow[] {
  const st = fs.statSync(file);
  const hit = CACHE.get(file);
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.rows;
  const byId = new Map<string, UsageRow>(); // one message is logged once per content block: keep its last line
  let n = 0;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.includes('"usage"')) continue;
    let d: any;
    try { d = JSON.parse(line); } catch { continue; }
    const u = d?.message?.usage;
    if (!u || typeof u !== "object" || typeof d.timestamp !== "string" || !Number.isFinite(Date.parse(d.timestamp))) continue;
    const tokens: Tokens = { input: num(u.input_tokens), output: num(u.output_tokens), cache_write: num(u.cache_creation_input_tokens), cache_read: num(u.cache_read_input_tokens) };
    if (!TOKEN_TYPES.some((t) => tokens[t] > 0)) continue;
    const id = typeof d.message.id === "string" ? d.message.id : typeof d.requestId === "string" ? d.requestId : `#${n++}`;
    byId.set(id, { at: new Date(Date.parse(d.timestamp)).toISOString(), session: String(d.sessionId ?? path.basename(file, ".jsonl")),
      sidechain: d.isSidechain === true, model: typeof d.message.model === "string" ? d.message.model : "unknown", tokens });
  }
  const rows = [...byId.values()];
  CACHE.set(file, { mtime: st.mtimeMs, size: st.size, rows });
  return rows;
}

/** Every *.jsonl under <logs>/<project>/ (subagent logs sit three levels down); symlinks are not followed. */
export function logFiles(dir: string, projects: string[] = []): string[] {
  const out: string[] = [];
  const walk = (d: string, depth: number) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory() && depth < 3) walk(path.join(d, e.name), depth + 1);
      else if (e.isFile() && e.name.endsWith(".jsonl")) out.push(path.join(d, e.name));
    }
  };
  let tops: fs.Dirent[];
  try { tops = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const p of tops) if (p.isDirectory() && (!projects.length || projects.includes(p.name))) walk(path.join(dir, p.name), 0);
  return out.sort();
}

/** The rate in force for `model` at `at`: the latest `from` on or before that day; an exact model beats a `*` one. */
export function rateFor(rates: Rate[], model: string, at: string): Rate | undefined {
  const day = at.slice(0, 10);
  const fits = rates.filter((r) => r.from <= day && (r.model === model || (r.model.endsWith("*") && model.startsWith(r.model.slice(0, -1)))));
  return fits.sort((a, b) => b.from.localeCompare(a.from) || Number(a.model.endsWith("*")) - Number(b.model.endsWith("*")))[0];
}
/** Cost in USD, or null when any token type used has no rate. */
export function priceOf(rates: Rate[], row: UsageRow): number | null {
  const r = rateFor(rates, row.model, row.at);
  if (!r) return null;
  let usd = 0;
  for (const t of TOKEN_TYPES) {
    if (!row.tokens[t]) continue;
    const per = r[t];
    if (per == null) return null;
    usd += (row.tokens[t] * per) / 1e6;
  }
  return usd;
}

export interface UsageQuery { item?: string; release?: string; from?: string; to?: string; logs?: string; now?: Date }

/**
 * Usage, attributed and priced. A message at time t belongs to the items of the agents whose status window
 * (started..updated) holds t, split evenly between them; else it is unattributed. Role: a sidechain message is
 * an agent's, any other the director's (the session that runs them).
 */
export function usage(built: Built, q: UsageQuery = {}) {
  const cfg = readUsageConfig(built);
  const rates = cfg.rates ?? [];
  const dir = (q.logs ?? process.env.DEVKIT_CLAUDE_LOGS ?? cfg.logs ?? "~/.claude/projects").replace(/^~(?=$|\/)/, os.homedir());
  const time = (s: string | undefined, end: boolean) => {
    if (s === undefined) return end ? Infinity : -Infinity;
    const t = Date.parse(s);
    if (!Number.isFinite(t)) throw new WriteError(`bad date '${s}'`);
    return end && /^\d{4}-\d{2}-\d{2}$/.test(s) ? t + DAY : t + (end ? 1 : 0); // `to` is inclusive; a bare day means the whole day
  };
  const from = time(q.from, false), to = time(q.to, true);
  const items = new Map(built.model.work.items.map((i) => [i.id, i]));
  if (q.item && !items.has(q.item)) throw new WriteError(`unknown work item '${q.item}'`);
  if (q.release && !built.model.work.releases.some((r) => r.id === q.release)) throw new WriteError(`unknown release '${q.release}'`);
  const windows = listAgents(built).filter((a) => a.item).map((a) => ({
    agent: a.id, item: a.item!, release: a.release ?? items.get(a.item!)?.release ?? null, from: Date.parse(a.started), to: Date.parse(a.updated) }));

  const total = tally(), unattributed = tally();
  const role = { director: tally(), agent: tally() };
  const byItem = new Map<string, { item: string; release: string | null; agents: Set<string>; director: Tally; agent: Tally; total: Tally }>();
  const byRelease = new Map<string, { release: string; director: Tally; agent: Tally; total: Tally }>();
  const byModel = new Map<string, Tally & { model: string }>();
  const bySession = new Map<string, Tally & { session: string; role: Role }>();
  const unpricedModels = new Set<string>();
  const add = (t: Tally, r: UsageRow, share: number, usd: number | null) => {
    t.messages += share;
    for (const k of TOKEN_TYPES) t.tokens[k] += r.tokens[k] * share;
    if (usd === null) t.unpriced += share; else t.cost += usd * share;
  };
  const files = logFiles(dir, cfg.projects);
  for (const f of files) for (const r of rowsOfLog(f)) {
    const t = Date.parse(r.at);
    if (t < from || t >= to) continue;
    const who: Role = r.sidechain ? "agent" : "director";
    const hits = windows.filter((w) => w.from <= t && t <= w.to);
    const shares = [...new Set(hits.map((w) => w.item))].map((item) => ({
      item, release: hits.find((w) => w.item === item)!.release, agents: hits.filter((w) => w.item === item).map((w) => w.agent) }));
    const kept = shares.filter((s) => (!q.item || s.item === q.item) && (!q.release || s.release === q.release));
    if ((q.item || q.release) && !kept.length) continue;
    const share = shares.length ? kept.length / shares.length : 1; // the part of this message the filter keeps
    const usd = priceOf(rates, r);
    if (usd === null) unpricedModels.add(r.model);
    add(total, r, share, usd);
    add(role[who], r, share, usd);
    const m = byModel.get(r.model) ?? { model: r.model, ...tally() };
    add(m, r, share, usd); byModel.set(r.model, m);
    const s = bySession.get(r.session + who) ?? { session: r.session, role: who, ...tally() };
    add(s, r, share, usd); bySession.set(r.session + who, s);
    if (!shares.length) { add(unattributed, r, 1, usd); continue; }
    for (const k of kept) {
      const part = 1 / shares.length;
      const it = byItem.get(k.item) ?? { item: k.item, release: k.release, agents: new Set<string>(), director: tally(), agent: tally(), total: tally() };
      k.agents.forEach((a) => it.agents.add(a));
      add(it[who], r, part, usd); add(it.total, r, part, usd); byItem.set(k.item, it);
      if (k.release) {
        const rel = byRelease.get(k.release) ?? { release: k.release, director: tally(), agent: tally(), total: tally() };
        add(rel[who], r, part, usd); add(rel.total, r, part, usd); byRelease.set(k.release, rel);
      }
    }
  }
  const round = <T extends Tally>(t: T): T => ({ ...t, messages: Math.round(t.messages * 100) / 100, unpriced: Math.round(t.unpriced * 100) / 100,
    cost: Math.round(t.cost * 1e6) / 1e6, tokens: Object.fromEntries(TOKEN_TYPES.map((k) => [k, Math.round(t.tokens[k])])) as Tokens });
  const costOf = (x: Tally | { total: Tally }) => ("total" in x ? x.total : x);
  const byCost = (a: Tally | { total: Tally }, b: Tally | { total: Tally }) => costOf(b).cost - costOf(a).cost || costOf(b).messages - costOf(a).messages;
  return {
    at: (q.now ?? new Date()).toISOString(),
    filter: { item: q.item ?? null, release: q.release ?? null, from: q.from ?? null, to: q.to ?? null },
    logs: { found: fs.existsSync(dir), files: files.length },
    rates: { file: path.relative(built.root, usageConfigFile(built)), count: rates.length },
    total: round(total), byRole: { director: round(role.director), agent: round(role.agent) },
    byItem: [...byItem.values()].sort(byCost).map((x) => ({ item: x.item, release: x.release, agents: [...x.agents].sort(), director: round(x.director), agent: round(x.agent), total: round(x.total) })),
    byRelease: [...byRelease.values()].sort(byCost).map((x) => ({ release: x.release, director: round(x.director), agent: round(x.agent), total: round(x.total) })),
    byModel: [...byModel.values()].sort(byCost).map(round),
    bySession: [...bySession.values()].sort(byCost).map(round),
    unattributed: round(unattributed),
    unpricedModels: [...unpricedModels].sort(),
  };
}
