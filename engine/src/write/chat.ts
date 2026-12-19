// Live chat with background agents (WI-0018, SPEC §4.6): one thread per agent, kept in
// <workspace work dir>/chat/<agent>.yaml — runtime data like agent status: never hashed, ignored by git.
// The owner writes from the hub (HTTP, always as "human"); an agent (a Claude session the director runs)
// reads and answers through MCP `devkit_chat` or the CLI, always as "agent". No outside service:
// the file is the channel. Each side has a read mark, so "unread" is exact for both.
// Attachments (WI-0048): pasted files and images, kept beside the thread in chat/<agent>/<message>-<n>.<ext>,
// with the inbox's decoder and limits (attach.ts); runtime data like the thread, never hashed.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { workspaceWorkDir } from "../core/access.ts";
import type { Built } from "../core/model.ts";
import { LIMITS } from "./limits.ts";
import { decodePasted, PASTE_LIMITS, type Pasted } from "./attach.ts";
import { readYamlFile, safeRemove, safeWrite, withWriteLock, WriteError } from "./files.ts";

export type ChatFrom = "human" | "agent";
/** A stored attachment: `file` is its name in chat/<agent>/, `name` the sender's (cleaned) file name. */
export interface ChatAttachment { name: string; file: string; type: string; bytes: number; image: boolean }
export interface ChatMessage { id: number; at: string; from: ChatFrom; text: string; item?: string; attachments?: ChatAttachment[] }
export interface ChatThread {
  devkit: 1; agent: string;
  messages: ChatMessage[];                 // oldest first; at most CHAT_KEEP
  read: { human: number; agent: number };  // id of the last message each side has seen
}
export interface ChatSummary { agent: string; messages: number; last?: ChatMessage; unread: { human: number; agent: number } }

export const CHAT_KEEP = 500;
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const ATTACHMENT_FILE = /^[0-9]{1,9}-[0-9]{1,2}\.[a-z0-9]{1,10}$/;

export function chatDir(built: Built): string {
  return path.join(workspaceWorkDir(built) ?? path.join(built.root, "work"), "chat");
}

function fileOf(built: Built, agent: string): string {
  if (!ID.test(agent)) throw new WriteError(`bad agent id '${agent}' (use [a-z0-9._-], up to 64)`);
  return path.join(chatDir(built), `${agent}.yaml`);
}

function load(built: Built, agent: string): ChatThread {
  const file = fileOf(built, agent);
  const t = readYamlFile<ChatThread>(file, path.relative(built.root, file));
  if (!t) return { devkit: 1, agent, messages: [], read: { human: 0, agent: 0 } };
  if (!Array.isArray(t.messages)) throw new WriteError(`${path.relative(built.root, file)} has no message list; nothing written`);
  return { devkit: 1, agent, messages: t.messages, read: { human: Number(t.read?.human ?? 0), agent: Number(t.read?.agent ?? 0) } };
}

const unread = (t: ChatThread) => ({
  human: t.messages.filter((m) => m.from === "agent" && m.id > t.read.human).length,
  agent: t.messages.filter((m) => m.from === "human" && m.id > t.read.agent).length,
});

/** Add a message. The writer has seen everything up to it, so its own read mark moves too. */
export function postChat(built: Built, agent: string, input: { from: ChatFrom; text?: string; item?: string; attachments?: unknown; now?: Date }): ChatMessage {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  const pasted = input.attachments === undefined ? [] : input.attachments;
  if (!Array.isArray(pasted)) throw new WriteError("attachments must be a list");
  if (pasted.length > PASTE_LIMITS.count) throw new WriteError(`more than ${PASTE_LIMITS.count} attachments`);
  const decoded = (pasted as Pasted[]).map((p, i) => decodePasted(p, i, { label: "attachment" }));
  if (!text && !decoded.length) throw new WriteError("a chat message needs `text` or an attachment");
  if (text.length > LIMITS.text) throw new WriteError(`a chat message is over ${LIMITS.text} characters`);
  if (input.from !== "human" && input.from !== "agent") throw new WriteError("from must be human or agent");
  if (input.item !== undefined && !built.model.work.items.some((i) => i.id === input.item)) throw new WriteError(`unknown work item '${input.item}'`);
  const file = fileOf(built, agent);
  return withWriteLock(built.root, () => {
    const t = load(built, agent);
    const id = (t.messages.at(-1)?.id ?? 0) + 1;
    const dir = path.dirname(file);
    const attachments: ChatAttachment[] = decoded.map((d, i) => ({ name: d.name, file: `${id}-${i + 1}.${d.ext}`, type: d.type, bytes: d.bytes.length, image: d.image }));
    // files first, each atomic; the thread last, so a message never points at a half-written file
    decoded.forEach((d, i) => safeWrite(dir, path.join(dir, agent, attachments[i]!.file), d.bytes));
    const msg: ChatMessage = { id, at: (input.now ?? new Date()).toISOString(), from: input.from, text,
      ...(input.item ? { item: input.item } : {}), ...(attachments.length ? { attachments } : {}) };
    const all = [...t.messages, msg];
    t.messages = all.slice(-CHAT_KEEP);
    for (const old of all.slice(0, -CHAT_KEEP)) for (const a of old.attachments ?? [])
      if (ATTACHMENT_FILE.test(a.file)) safeRemove(dir, path.join(dir, agent, a.file)); // dropped with its message
    t.read[input.from] = id;
    fs.mkdirSync(dir, { recursive: true });
    safeWrite(path.dirname(file), file, YAML.stringify(t, { lineWidth: 0 }));
    return msg;
  });
}

/** Messages after `since` (default all), and optionally move the reader's mark to the last one. */
export function readChat(built: Built, agent: string, opts: { as?: ChatFrom; since?: number; markRead?: boolean } = {}): ChatThread & { unread: { human: number; agent: number } } {
  const file = fileOf(built, agent);
  const run = () => {
    const t = load(built, agent);
    const out = { ...t, messages: t.messages.filter((m) => m.id > (opts.since ?? 0)) };
    const last = t.messages.at(-1)?.id ?? 0;
    if (opts.markRead && opts.as && t.messages.length && t.read[opts.as] < last) {
      t.read[opts.as] = last;
      safeWrite(path.dirname(file), file, YAML.stringify(t, { lineWidth: 0 }));
      out.read = { ...t.read };
    }
    return { ...out, unread: unread({ ...t }) };
  };
  return opts.markRead ? withWriteLock(built.root, run) : run();
}

/** Every thread, the one with the newest message first. */
export function listChats(built: Built): ChatSummary[] {
  const dir = chatDir(built);
  if (!fs.existsSync(dir)) return [];
  const out: ChatSummary[] = [];
  for (const f of fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isFile() && /\.yaml$/.test(x.name)).map((x) => x.name)) {
    const agent = f.replace(/\.yaml$/, "");
    if (!ID.test(agent)) continue;
    let t: ChatThread;
    try { t = load(built, agent); } catch { continue; } // a broken thread is shown by reading it, not here
    const last = t.messages.at(-1);
    out.push({ agent, messages: t.messages.length, ...(last ? { last } : {}), unread: unread(t) });
  }
  return out.sort((a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? "") || a.agent.localeCompare(b.agent));
}

/** One attachment of a thread, only when a message of that thread names it; the path is confined to chat/<agent>/. */
export function chatAttachment(built: Built, agent: string, file: string): (ChatAttachment & { path: string }) | undefined {
  const thread = fileOf(built, agent);
  if (!ATTACHMENT_FILE.test(file)) return undefined;
  const a = load(built, agent).messages.flatMap((m) => m.attachments ?? []).find((x) => x.file === file);
  if (!a) return undefined;
  const dir = path.join(path.dirname(thread), agent);
  let real: string;
  try { real = fs.realpathSync(path.join(dir, file)); } catch { return undefined; }
  const rel = path.relative(fs.realpathSync(dir), real);
  const st = fs.statSync(real);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !st.isFile()) return undefined;
  return { ...a, bytes: st.size, path: real };
}
