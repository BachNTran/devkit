// Live chat with background agents (WI-0018, SPEC §4.6): one thread per agent, kept in
// <workspace work dir>/chat/<agent>.yaml — runtime data like agent status: never hashed, ignored by git.
// The owner writes from the hub (HTTP, always as "human"); an agent (a Claude session the director runs)
// reads and answers through MCP `devkit_chat` or the CLI, always as "agent". No outside service:
// the file is the channel. Each side has a read mark, so "unread" is exact for both.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { workspaceWorkDir } from "../core/access.ts";
import type { Built } from "../core/model.ts";
import { LIMITS } from "./limits.ts";
import { readYamlFile, safeWrite, withWriteLock, WriteError } from "./files.ts";

export type ChatFrom = "human" | "agent";
export interface ChatMessage { id: number; at: string; from: ChatFrom; text: string; item?: string }
export interface ChatThread {
  devkit: 1; agent: string;
  messages: ChatMessage[];                 // oldest first; at most CHAT_KEEP
  read: { human: number; agent: number };  // id of the last message each side has seen
}
export interface ChatSummary { agent: string; messages: number; last?: ChatMessage; unread: { human: number; agent: number } }

export const CHAT_KEEP = 500;
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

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
export function postChat(built: Built, agent: string, input: { from: ChatFrom; text: string; item?: string; now?: Date }): ChatMessage {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new WriteError("a chat message needs `text`");
  if (text.length > LIMITS.text) throw new WriteError(`a chat message is over ${LIMITS.text} characters`);
  if (input.from !== "human" && input.from !== "agent") throw new WriteError("from must be human or agent");
  if (input.item !== undefined && !built.model.work.items.some((i) => i.id === input.item)) throw new WriteError(`unknown work item '${input.item}'`);
  const file = fileOf(built, agent);
  return withWriteLock(built.root, () => {
    const t = load(built, agent);
    const id = (t.messages.at(-1)?.id ?? 0) + 1;
    const msg: ChatMessage = { id, at: (input.now ?? new Date()).toISOString(), from: input.from, text, ...(input.item ? { item: input.item } : {}) };
    t.messages = [...t.messages, msg].slice(-CHAT_KEEP);
    t.read[input.from] = id;
    fs.mkdirSync(path.dirname(file), { recursive: true });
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
  for (const f of fs.readdirSync(dir).filter((x) => /\.yaml$/.test(x))) {
    const agent = f.replace(/\.yaml$/, "");
    if (!ID.test(agent)) continue;
    let t: ChatThread;
    try { t = load(built, agent); } catch { continue; } // a broken thread is shown by reading it, not here
    const last = t.messages.at(-1);
    out.push({ agent, messages: t.messages.length, ...(last ? { last } : {}), unread: unread(t) });
  }
  return out.sort((a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? "") || a.agent.localeCompare(b.agent));
}
