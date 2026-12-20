// Append to a work item's thread (SPEC §4), preserving the YAML's comments and formatting.
// The item is written where it lives: the workspace work/ or its repo's work/ (SPEC §4.1).
import { reposOf, schemasOf, workDirs, workItemFile, workspaceWorkDir } from "../core/access.ts";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { Built } from "../core/model.ts";
import { LIMITS } from "./limits.ts";
import type { ItemSource, Place, ThreadEntry, WorkItem } from "../core/types.ts";
import { sourceKey } from "../core/work.ts";
import { readChat } from "./chat.ts";
import { safeWrite, WriteError, withWriteLock } from "./files.ts";
import { recordsDir } from "./records.ts";

export interface PostInput {
  from: string; kind: string; text: string; open?: boolean; answers?: number; now?: Date;
  files?: string[];                  // WRK-11: a report lists the files it created or changed
  place?: Place;                     // WRK-12: an ask names where the owner pointed
}

/**
 * Append a thread entry. `kind: question` is open unless open:false.
 * `kind: answer` closes the question at index `answers` (default: the latest open question).
 */
function postThreadUnlocked(built: Built, itemId: string, input: PostInput): ThreadEntry {
  const item = workItemFile(built, itemId);
  if (!item) throw new WriteError(`unknown work item '${itemId}'`);
  for (const k of ["from", "kind", "text"] as const)
    if (typeof input[k] !== "string" || !input[k].trim()) throw new WriteError(`thread entry needs '${k}'`);
  if (!/^[a-z_-]+$/.test(input.kind)) throw new WriteError(`bad kind '${input.kind}'`);
  if (input.text.length > LIMITS.text || input.from.length > LIMITS.name) throw new WriteError(`thread entry over the size limit (text ${LIMITS.text}, from ${LIMITS.name})`);

  const doc = YAML.parseDocument(fs.readFileSync(item.file, "utf8"));
  if (doc.errors.length) throw new WriteError(`${item.rel} is not valid YAML (${doc.errors[0]!.message.split("\n")[0]!}); nothing written`);
  const thread = (doc.toJS()?.thread ?? []) as ThreadEntry[];
  const entry: ThreadEntry = { at: (input.now ?? new Date()).toISOString(), from: input.from, kind: input.kind, text: input.text };
  const files = (Array.isArray(input.files) ? input.files : []).filter((f) => typeof f === "string" && f.trim()).map((f) => f.trim());
  if (files.some((f) => path.isAbsolute(f) || f.split(/[\\/]/).includes(".."))) throw new WriteError("report files are paths relative to the workspace root");
  if (files.length) entry.files = files;
  if (input.place) entry.place = checkPlace(built, input.place);
  if (input.kind === "question") entry.open = input.open ?? true;
  if (input.kind === "answer") {
    let idx = input.answers;
    if (idx === undefined) {
      for (let i = thread.length - 1; i >= 0; i--) if (thread[i]?.kind === "question" && thread[i]?.open !== false) { idx = i; break; }
    }
    if (idx !== undefined) {
      if (thread[idx]?.kind !== "question") throw new WriteError(`thread[${idx}] of ${itemId} is not a question`);
      doc.setIn(["thread", idx, "open"], false);
      entry.answers = idx;
    }
  }
  if (doc.has("thread") && YAML.isSeq(doc.get("thread"))) doc.addIn(["thread"], doc.createNode(entry));
  else doc.set("thread", doc.createNode([entry]));
  safeWrite(item.dir, item.file, doc.toString({ lineWidth: 0 }));
  return entry;
}

/** A place on the canvas must exist: the module, and the facet and block when given. */
export function checkPlace(built: Built, p: Partial<Place>): Place {
  const mod = typeof p.module === "string" ? built.model.modules[p.module] : undefined;
  if (!mod) throw new WriteError(`unknown module '${String(p.module)}'`);
  const out: Place = { module: mod.id };
  if (p.facet) {
    const f = mod.facets.find((x) => x.id === p.facet);
    if (!f) throw new WriteError(`module ${mod.id} has no facet '${p.facet}'`);
    out.facet = f.id;
    if (p.block) {
      if (!f.nodes.some((n) => n.id === p.block)) throw new WriteError(`facet ${f.id} has no block '${p.block}'`);
      out.block = p.block;
    }
  } else if (p.block) throw new WriteError("a block needs its facet");
  return out;
}

/**
 * Contextual work requests (SPEC §4.4, WRK-12): the owner points at a block, a module or an empty canvas spot
 * and writes one sentence. With `item`, it becomes an `ask` entry on that open item; without, a new
 * planned work item bound to the place, in the work dir of the module's repo (WRK-13), else the
 * workspace's. It joins no release: the director plans it (scopes stay locked).
 */
function askWorkUnlocked(built: Built, input: AskInput): { item: string; created: boolean; entry: ThreadEntry } {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new WriteError("an ask needs `text`");
  if (text.length > LIMITS.text) throw new WriteError(`an ask is over ${LIMITS.text} characters`);
  const place = checkPlace(built, { module: input.module, facet: input.facet || undefined, block: input.block || undefined });
  const from = input.from === undefined ? [] : checkSources(built, input.from);
  const now = input.now ?? new Date();
  if (input.item) {
    const it = built.model.work.items.find((i) => i.id === input.item);
    if (!it) throw new WriteError(`unknown work item '${input.item}'`);
    if (it.status === "done") throw new WriteError(`${it.id} is done; ask on a new item instead`);
    const entry = postThread(built, it.id, { from: "human", kind: "ask", text, place, now });
    if (from.length) setSourcesUnlocked(built, it.id, from, false);
    return { item: it.id, created: false, entry };
  }
  let n = Math.max(0, ...built.model.work.items.map((i) => Number(/^WI-(\d+)$/.exec(i.id)?.[1] ?? 0))) + 1;
  // under the write lock: a concurrent writer may have taken the next id since the model was built
  const taken = (k: number) => workDirs(built)
    .some((d) => d && fs.existsSync(path.join(d, "items", `WI-${String(k).padStart(4, "0")}.yaml`)));
  while (taken(n)) n++;
  const id = `WI-${String(n).padStart(4, "0")}`;
  const repo = built.model.modules[place.module]?.repo;
  const dir = reposOf(built).find((r) => r.id === repo)?.workDir ?? workspaceWorkDir(built) ?? path.join(built.root, "work");
  const entry: ThreadEntry = { at: now.toISOString(), from: "human", kind: "ask", text, place };
  const item: WorkItem = {
    id, title: text.length > 80 ? `${text.slice(0, 77).trimEnd()}...` : text, type: "feature", status: "planned",
    touches: [place.module], place, summary: text, thread: [entry], ...(from.length ? { from } : {}),
  };
  const problems = schemasOf(built).check("workitem", item);
  if (problems.length) throw new WriteError(`invalid work item: ${problems.join("; ")}`);
  const file = path.join(dir, "items", `${id}.yaml`);
  if (fs.existsSync(file)) throw new WriteError(`${file} exists`);
  safeWrite(path.dirname(dir), file, YAML.stringify(item, { lineWidth: 0 }));
  return { item: id, created: true, entry };
}

/** postThread under the workspace write lock (D-109, WI-0036). */
export function postThread(built: Built, itemId: string, input: PostInput): ThreadEntry {
  return withWriteLock(built.root, () => postThreadUnlocked(built, itemId, input));
}

/** askWork under the workspace write lock (D-109, WI-0036). */
export function askWork(built: Built, input: AskInput): { item: string; created: boolean; entry: ThreadEntry } {
  return withWriteLock(built.root, () => askWorkUnlocked(built, input));
}

export interface AskInput { module: string; facet?: string; block?: string; text: string; item?: string; from?: unknown; now?: Date }

const SOURCE_FORMS = '{chat: "<agent>#<message id>"}, {inbox: "IN-<yyyymmdd>-<4 hex>"} or {feedback: "FB-<yyyymmdd>-<4 hex>"}';

/** WRK-20: each source well formed and existing: the chat message in its thread, the inbox note, the feedback entry. */
export function checkSources(built: Built, from: unknown): ItemSource[] {
  if (!Array.isArray(from)) throw new WriteError(`\`from\` is a list of ${SOURCE_FORMS}`);
  if (from.length > LIMITS.targets) throw new WriteError(`more than ${LIMITS.targets} sources`);
  return from.map((s): ItemSource => {
    const o = (s && typeof s === "object" && !Array.isArray(s) ? s : {}) as Record<string, unknown>;
    const [k, v] = Object.entries(o)[0] ?? [];
    if (Object.keys(o).length !== 1 || typeof v !== "string") throw new WriteError(`a source is one of ${SOURCE_FORMS}`);
    if (k === "chat") {
      const m = /^([a-z0-9][a-z0-9._-]{0,63})#([1-9][0-9]{0,8})$/.exec(v);
      if (!m || !readChat(built, m[1]!).messages.some((x) => x.id === Number(m[2]))) throw new WriteError(`no chat message '${v}'`);
      return { chat: v };
    }
    if (k === "inbox") {
      if (!/^IN-[0-9]{8}-[0-9a-f]{4}$/.test(v) || !fs.existsSync(path.join(recordsDir(built), "inbox", `${v}.yaml`))) throw new WriteError(`no inbox note '${v}'`);
      return { inbox: v };
    }
    if (k === "feedback") {
      if (!/^FB-[0-9]{8}-[0-9a-f]{4}$/.test(v) || !built.model.feedback.some((f) => f.id === v)) throw new WriteError(`no feedback entry '${v}'`);
      return { feedback: v };
    }
    throw new WriteError(`a source is one of ${SOURCE_FORMS}`);
  });
}

/** Add checked sources to an item's `from` (each once), or set the list with `replace`; the file keeps its comments. */
function setSourcesUnlocked(built: Built, itemId: string, add: ItemSource[], replace: boolean): ItemSource[] {
  const item = workItemFile(built, itemId);
  if (!item) throw new WriteError(`unknown work item '${itemId}'`);
  const doc = YAML.parseDocument(fs.readFileSync(item.file, "utf8"));
  if (doc.errors.length) throw new WriteError(`${item.rel} is not valid YAML (${doc.errors[0]!.message.split("\n")[0]!}); nothing written`);
  const cur = replace ? [] : ((doc.toJS()?.from ?? []) as ItemSource[]);
  const seen = new Set(cur.map(sourceKey));
  const next = [...cur, ...add.filter((s) => !seen.has(sourceKey(s)) && seen.add(sourceKey(s)))];
  if (next.length) doc.set("from", doc.createNode(next));
  else doc.delete("from");
  const problems = schemasOf(built).check("workitem", doc.toJS());
  if (problems.length) throw new WriteError(`invalid work item: ${problems.join("; ")}`);
  safeWrite(item.dir, item.file, doc.toString({ lineWidth: 0 }));
  return next;
}

/** WRK-20: record the sources an item was made from (MCP devkit_work_from), under the write lock. */
export function setItemSources(built: Built, itemId: string, from: unknown, opts: { replace?: boolean } = {}): ItemSource[] {
  return withWriteLock(built.root, () => setSourcesUnlocked(built, itemId, checkSources(built, from), opts.replace === true));
}
