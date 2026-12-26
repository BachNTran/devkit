// The extension's only door to the dev kit: the engine's HTTP API (SPEC §4-5). Uses fetch and web streams
// only, so the same code runs in desktop VS Code (Node extension host) and in a browser editor (web worker).
// There is no approve or revoke call here, on purpose: approving happens on the hub with the passcode (WAY-23).
import type { InboxTarget, Model, Place } from "../../contract/index.ts";

export interface AttentionEntry { kind: string; title: string; topic: string; rank: number; link: string }
export interface Attention { at: string; total: number; groups: { topic: string; rank: number; count: number; entries: AttentionEntry[] }[] }
export interface AgentStatus {
  id: string; role?: string; item?: string; release?: string; doing?: string;
  state: "running" | "waiting" | "done"; updated: string; online?: boolean; stale?: boolean;
}
export interface AgentsFeed { at: string; agents: AgentStatus[] }
export interface ChatMessage { id: number; at: string; from: "human" | "agent"; text: string; item?: string; attachments?: { name: string }[] }
export interface ChatThread { agent: string; messages: ChatMessage[]; unread: { human: number; agent: number } }
export interface ChatList { at: string; threads: ChatThread[] }
export interface HubEvent { event: string; data: string }

export class HubError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** The hub URL from settings, checked: http(s) only, no trailing slash. Throws on anything else. */
export function hubBase(url: string): string {
  let u: URL;
  try { u = new URL(url.trim()); } catch { throw new HubError(0, `devkit.hubUrl is not a URL: '${url}'`); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HubError(0, `devkit.hubUrl must be http or https, not ${u.protocol}`);
  return (u.origin + u.pathname).replace(/\/+$/, "");
}

const enc = encodeURIComponent;

export function hubClient(url: string, fetchFn: typeof fetch = (...a) => fetch(...a)) {
  const base = hubBase(url);
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetchFn(base + path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    } catch (e) {
      throw new HubError(0, `hub not reachable at ${base}: ${(e as Error).message}`);
    }
    const text = await res.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON: keep the status line */ }
    if (!res.ok) throw new HubError(res.status, (data as { error?: string } | null)?.error ?? `${method} ${path}: ${res.status} ${res.statusText}`);
    return data as T;
  }
  return {
    base,
    model: () => call<Model>("GET", "/api/model"),
    attention: () => call<Attention>("GET", "/api/attention"),
    agents: () => call<AgentsFeed>("GET", "/api/agents"),
    chats: () => call<ChatList>("GET", "/api/chat"),
    chat: (agent: string) => call<ChatThread>("GET", `/api/chat/${enc(agent)}`),
    say: (agent: string, text: string) => call<{ message: ChatMessage }>("POST", `/api/chat/${enc(agent)}`, { text }),
    markRead: (agent: string) => call<unknown>("POST", `/api/chat/${enc(agent)}/read`, {}),
    /** SPEC §4.4: a sentence on a place becomes a work item for the director. */
    ask: (place: Place, text: string) => call<{ item: string; created: boolean }>("POST", "/api/ask", { ...place, text }),
    /** SPEC §4.2: a note to the director's inbox. */
    note: (text: string, targets: InboxTarget[], url?: string) => call<{ entry: { id: string } }>("POST", "/api/inbox", { text, targets, url }),
    /** SPEC §4.5-4.6: the SSE stream, read with fetch so it also works where EventSource is missing. Resolves when it ends. */
    async events(on: (e: HubEvent) => void, signal: AbortSignal): Promise<void> {
      const res = await fetchFn(base + "/api/events", { signal, headers: { accept: "text/event-stream" } });
      if (!res.ok || !res.body) throw new HubError(res.status, `GET /api/events: ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      const feed = sseParser();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        for (const e of feed(dec.decode(value, { stream: true }))) on(e);
      }
    },
  };
}
export type HubClient = ReturnType<typeof hubClient>;

/** Server-Sent Events framing: feed it text chunks, get back the complete events (the default event name is `message`). */
export function sseParser(): (chunk: string) => HubEvent[] {
  let buf = "";
  return (chunk) => {
    buf += chunk.replace(/\r\n?/g, "\n");
    const out: HubEvent[] = [];
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith(":")) continue;
        const c = line.indexOf(":");
        const field = c < 0 ? line : line.slice(0, c);
        const value = c < 0 ? "" : line.slice(c + 1).replace(/^ /, "");
        if (field === "event") event = value;
        else if (field === "data") data.push(value);
      }
      if (data.length) out.push({ event, data: data.join("\n") });
    }
    return out;
  };
}
