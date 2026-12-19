import bundled, { modelSource } from 'virtual:facet-model';
import type { AgentsFeed, ChatFeed, ChatMessage, ChatThread, FacetDraft, FeedbackItem, FileDiff, Model } from '../types';

export const LIVE = import.meta.env.VITE_DEVKIT_LIVE === '1';

/** A static package (`devkit site`, SPEC §5.1) carries its model inline in <script id="devkit-model">. */
function inlineModel(): Model | null {
  const el = typeof document !== 'undefined' ? document.getElementById('devkit-model') : null;
  if (!el?.textContent) return null;
  try { return JSON.parse(el.textContent) as Model; } catch { return null; }
}
const INLINE = !LIVE ? inlineModel() : null;
export const SOURCE_LABEL = LIVE ? 'live · /api/model' : INLINE ? 'static · package' : `static · ${modelSource}`;

export async function loadModel(): Promise<Model> {
  if (!LIVE) {
    const m = INLINE ?? bundled;
    if (!m) throw new Error('No model in this build or page.');
    return m;
  }
  const res = await fetch('/api/model', { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`GET /api/model → ${res.status}`);
  return (await res.json()) as Model;
}

/** One SSE connection for every live feed (model `changed`, `agents`, `chat`); null without SSE. */
let events: EventSource | null | undefined;
function sharedEvents(): EventSource | null {
  if (events !== undefined) return events;
  try {
    events = LIVE && typeof EventSource !== 'undefined' ? new EventSource('/api/events') : null;
  } catch {
    events = null; // no SSE: polls carry the feeds
  }
  return events;
}
/** Listen to one SSE event; returns an unsubscribe. */
function onEvent(name: string, fn: (data: string) => void): () => void {
  const es = sharedEvents();
  if (!es) return () => {};
  const h = (e: Event) => fn((e as MessageEvent).data);
  es.addEventListener(name, h);
  return () => es.removeEventListener(name, h);
}

/** Live mode: call `onChange` whenever the engine says the model changed. Returns an unsubscribe. */
export function subscribe(onChange: () => void): () => void {
  if (!LIVE) return () => {};
  return onEvent('changed', () => onChange());
}

/** A live feed: GET it now, then on its SSE event (the event's data is the feed), polled as a fallback. */
function watchFeed<T>(url: string, event: string, every: number, onFeed: (f: T) => void): () => void {
  if (!LIVE) return () => {};
  let stop = false;
  const pull = () => fetch(url).then((r) => (r.ok ? r.json() : null)).then((f) => { if (f && !stop) onFeed(f as T); }).catch(() => {});
  pull();
  const timer = setInterval(pull, every);
  const off = onEvent(event, (data) => { try { onFeed(JSON.parse(data) as T); } catch { /* bad frame: keep the last feed */ } });
  return () => { stop = true; clearInterval(timer); off(); };
}

/** SPEC §4.5 — the agent feed. */
export const watchAgents = (onFeed: (f: AgentsFeed) => void) => watchFeed('/api/agents', 'agents', 20_000, onFeed);

/** SPEC §4.6 — chat threads with agents: summaries, live. */
export const watchChat = (onFeed: (f: ChatFeed) => void) => watchFeed('/api/chat', 'chat', 20_000, onFeed);
export async function fetchChatThread(agent: string, since?: number): Promise<ChatThread> {
  const res = await fetch(`/api/chat/${encodeURIComponent(agent)}${since ? `?since=${since}` : ''}`);
  if (!res.ok) throw await errOf(res, `GET /api/chat/${agent}`);
  return (await res.json()) as ChatThread;
}
export async function postChatMessage(agent: string, text: string, item?: string): Promise<ChatMessage> {
  const res = await fetch(`/api/chat/${encodeURIComponent(agent)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, ...(item ? { item } : {}) }),
  });
  if (!res.ok) throw await errOf(res, `POST /api/chat/${agent}`);
  return ((await res.json()) as { message: ChatMessage }).message;
}
export async function postChatRead(agent: string): Promise<void> {
  const res = await fetch(`/api/chat/${encodeURIComponent(agent)}/read`, { method: 'POST' });
  if (!res.ok) throw await errOf(res, `POST /api/chat/${agent}/read`);
}

export async function postApprove(module: string, scope: string): Promise<void> {
  const res = await fetch('/api/approve', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ module, scope, by: 'human:viewer' }),
  });
  if (!res.ok) throw new Error(`POST /api/approve → ${res.status}`);
}

async function errOf(res: Response, what: string): Promise<Error> {
  const body = await res.json().catch(() => null);
  return new Error(body?.error ?? `${what} → ${res.status}`);
}

/** §2.5 — leave feedback on a module, or on one block of one of its facets. Returns the new item. */
export async function postFeedback(module: string, facet: string | undefined, block: string | undefined, text: string): Promise<FeedbackItem> {
  const res = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ module, facet, block, text }),
  });
  if (!res.ok) throw await errOf(res, 'POST /api/feedback');
  return (await res.json()) as FeedbackItem;
}

/** §3.2 — write a facet's draft; an empty draft deletes the file. */
export async function putDraft(module: string, facet: string, draft: FacetDraft): Promise<{ item?: string | null }> {
  const res = await fetch('/api/drafts', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ module, facet, draft }),
  });
  if (!res.ok) throw await errOf(res, 'PUT /api/drafts');
  return (await res.json().catch(() => ({}))) as { item?: string | null };
}

export async function deleteDraft(module: string, facet: string): Promise<void> {
  const res = await fetch(`/api/drafts?module=${encodeURIComponent(module)}&facet=${encodeURIComponent(facet)}`, { method: 'DELETE' });
  if (!res.ok) throw await errOf(res, 'DELETE /api/drafts');
}

export async function fetchDiff(module: string, path: string): Promise<FileDiff> {
  const res = await fetch(`/api/diff?module=${encodeURIComponent(module)}&path=${encodeURIComponent(path)}`);
  if (!res.ok) throw new Error(`GET /api/diff → ${res.status}`);
  return (await res.json()) as FileDiff;
}

export async function postThreadReply(item: string, text: string): Promise<void> {
  const res = await fetch(`/api/work/${encodeURIComponent(item)}/thread`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'human', kind: 'answer', text }),
  });
  if (!res.ok) throw new Error(`POST /api/work/${item}/thread → ${res.status}`);
}

/** SPEC §4.2 — a hub note for the director's inbox (the hub's feedback button). */
export interface InboxTarget { kind: 'block' | 'module' | 'facet' | 'item' | 'doc' | 'element'; label?: string; module?: string; facet?: string; block?: string; item?: string; path?: string; selector?: string }
export interface InboxNote { text: string; url?: string; targets: InboxTarget[]; images: { type: string; data: string }[] }
export async function postInbox(note: InboxNote): Promise<{ id: string }> {
  const res = await fetch('/api/inbox', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(note) });
  if (!res.ok) throw await errOf(res, 'POST /api/inbox');
  return ((await res.json()) as { entry: { id: string } }).entry;
}

/** SPEC §4.4 — point and tell: a sentence on a place becomes a work item, or an `ask` on an open item. */
export async function postAsk(a: { module: string; facet?: string; block?: string; text: string; item?: string }): Promise<{ item: string; created: boolean }> {
  const res = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) });
  if (!res.ok) throw await errOf(res, 'POST /api/ask');
  return (await res.json()) as { item: string; created: boolean };
}

/** §1.3 — import a repo into the hub's workspace: the server clones it (main + submodules) and adds it. */
export interface ImportResult { id: string; path: string; url: string; branch: string; module: string; modules: number; errors: number }
export async function postImport(req: { url: string; id?: string; path?: string; branch?: string }): Promise<ImportResult> {
  const res = await fetch('/api/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) });
  if (!res.ok) throw await errOf(res, 'POST /api/import');
  return (await res.json()) as ImportResult;
}
