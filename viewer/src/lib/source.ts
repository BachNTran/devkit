import bundled, { modelSource } from 'virtual:facet-model';
import type { DocsTreeOp } from './docs';
import type { ChecksFeed, ChecksRequest, DocsNode, AgentsFeed, AttentionFeed, BacklogFeed, ChatFeed, UsageFeed, ChatMessage, ChatThread, FacetDraft, FeedbackItem, FileDiff, Model } from '../types';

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

/** SPEC §4.7 — the attention queue. It has no SSE event of its own: pulled now, on every model or chat
 *  change (what it reads), and every 30 s. */
export function watchAttention(onFeed: (f: AttentionFeed) => void): () => void {
  if (!LIVE) return () => {};
  let stop = false;
  const pull = () => fetch('/api/attention').then((r) => (r.ok ? r.json() : null)).then((f) => { if (f && !stop) onFeed(f as AttentionFeed); }).catch(() => {});
  pull();
  const timer = setInterval(pull, 30_000);
  const offs = ['changed', 'chat'].map((e) => onEvent(e, pull));
  return () => { stop = true; clearInterval(timer); offs.forEach((f) => f()); };
}

/** SPEC §4.12 — run-checks requests: pulled now, on every records change (`changed`) and every 30 s. */
export const fetchChecks = (): Promise<ChecksFeed | null> => fetch('/api/checks').then((r) => (r.ok ? r.json() : null)).catch(() => null);
export function watchChecks(onFeed: (f: ChecksFeed) => void): () => void {
  if (!LIVE) return () => {};
  let stop = false;
  const pull = () => fetchChecks().then((f) => { if (f && !stop) onFeed(f); });
  pull();
  const timer = setInterval(pull, 30_000);
  const off = onEvent('changed', pull);
  return () => { stop = true; clearInterval(timer); off(); };
}
/** Queue a run for the director (never runs anything here); `queued: false` when one already waits. */
export async function postChecksRequest(at: { module?: string; facet?: string } = {}): Promise<{ request: ChecksRequest; queued: boolean }> {
  const res = await fetch('/api/checks/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(at) });
  if (!res.ok) throw await errOf(res, 'POST /api/checks/request');
  return (await res.json()) as { request: ChecksRequest; queued: boolean };
}

/** SPEC §4.8 — the review backlog of the default owner, and marking entries seen. */
export async function fetchBacklog(): Promise<BacklogFeed> {
  const res = await fetch('/api/backlog');
  if (!res.ok) throw await errOf(res, 'GET /api/backlog');
  return (await res.json()) as BacklogFeed;
}
export async function postSeen(body: { items?: string[]; modules?: string[]; docs?: string[]; all?: boolean }): Promise<{ owner: string; marked: number }> {
  const res = await fetch('/api/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw await errOf(res, 'POST /api/seen');
  return (await res.json()) as { owner: string; marked: number };
}

/** SPEC §4.9 — token usage and cost from the server's Claude Code logs (`from`: an ISO time or a day). */
export async function fetchUsage(q: { item?: string; release?: string; from?: string; to?: string } = {}): Promise<UsageFeed> {
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString();
  const res = await fetch(`/api/usage${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw await errOf(res, 'GET /api/usage');
  return (await res.json()) as UsageFeed;
}

/** SPEC §4.6 — chat threads with agents: summaries, live. */
export const watchChat = (onFeed: (f: ChatFeed) => void) => watchFeed('/api/chat', 'chat', 20_000, onFeed);
export async function fetchChatThread(agent: string, since?: number): Promise<ChatThread> {
  const res = await fetch(`/api/chat/${encodeURIComponent(agent)}${since ? `?since=${since}` : ''}`);
  if (!res.ok) throw await errOf(res, `GET /api/chat/${agent}`);
  return (await res.json()) as ChatThread;
}
/** WI-0048: `attachments` are `data:` URLs with their file name and type (at most 4, 5 MB each; the engine checks). */
export interface ChatUpload { name: string; type: string; data: string }
export async function postChatMessage(agent: string, text: string, item?: string, attachments?: ChatUpload[]): Promise<ChatMessage> {
  const res = await fetch(`/api/chat/${encodeURIComponent(agent)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, ...(item ? { item } : {}), ...(attachments?.length ? { attachments } : {}) }),
  });
  if (!res.ok) throw await errOf(res, `POST /api/chat/${agent}`);
  return ((await res.json()) as { message: ChatMessage }).message;
}
export const chatFileUrl = (agent: string, file: string) => `/api/chat/${encodeURIComponent(agent)}/files/${encodeURIComponent(file)}`;
export async function postChatRead(agent: string): Promise<void> {
  const res = await fetch(`/api/chat/${encodeURIComponent(agent)}/read`, { method: 'POST' });
  if (!res.ok) throw await errOf(res, `POST /api/chat/${agent}/read`);
}

// Approvals (SPEC §4.10, WAY-23): only the owner, on the hub, with the passcode. The session token from the
// login lives in sessionStorage (this tab, until it closes); the passcode itself is never kept.
const TOKEN_KEY = 'devkit-approver';
/** The engine wants the passcode (no token, or it expired): the caller asks for it and tries again. */
export class NeedPasscode extends Error {}
function approverToken(): string | null {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function keepToken(t: string | null): void {
  try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* private mode: ask each time */ }
}
export const hasApproverSession = (): boolean => !!approverToken();
export async function approverStatus(): Promise<{ passcode: boolean; session: boolean }> {
  const t = approverToken();
  const res = await fetch('/api/approver', { headers: t ? { authorization: `Bearer ${t}` } : {} });
  if (!res.ok) throw await errOf(res, 'GET /api/approver');
  return (await res.json()) as { passcode: boolean; session: boolean };
}
/** Log in with the passcode, or (with `confirm`) set it the first time. */
export async function approverEnter(passcode: string, confirm?: string): Promise<void> {
  const setup = confirm !== undefined;
  const res = await fetch(`/api/approver/${setup ? 'setup' : 'login'}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(setup ? { passcode, confirm } : { passcode }),
  });
  if (!res.ok) throw await errOf(res, `POST /api/approver/${setup ? 'setup' : 'login'}`);
  keepToken(((await res.json()) as { token: string }).token);
}
async function approverSend(method: 'POST' | 'DELETE', path: string, body?: unknown): Promise<unknown> {
  const t = approverToken();
  if (!t) throw new NeedPasscode('approve needs passcode');
  const res = await fetch(path, {
    method, headers: { authorization: `Bearer ${t}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (res.status === 401) { keepToken(null); throw new NeedPasscode('approve needs passcode'); }
  if (!res.ok) throw await errOf(res, `${method} ${path}`);
  return res.json();
}
const approverPost = async (path: string, body: unknown): Promise<void> => { await approverSend('POST', path, body); };

/** SPEC §4.13, WI-0079: the user's own API key. Only whether one is set and its last 4 ever come back. */
export interface SecretsStatus { anthropicKey: boolean; last4?: string }
export async function fetchSecrets(): Promise<SecretsStatus> {
  const res = await fetch('/api/secrets');
  if (!res.ok) throw await errOf(res, 'GET /api/secrets');
  return (await res.json()) as SecretsStatus;
}
/** Passcode session needed (run through asApprover). The key is sent once and never kept in the page. */
export const putAnthropicKey = (key: string) => approverSend('POST', '/api/secrets/anthropic-key', { key }) as Promise<SecretsStatus>;
export const deleteAnthropicKey = () => approverSend('DELETE', '/api/secrets/anthropic-key') as Promise<SecretsStatus & { removed: boolean }>;
/** SPEC §5.3, WI-0077: where the editor is; its url and token come only with an approver session. */
export async function fetchEditorAccess(): Promise<{ configured: boolean; session?: boolean; url?: string; root?: string; token?: string }> {
  const t = approverToken();
  const res = await fetch('/api/editor', { headers: t ? { authorization: `Bearer ${t}` } : {} }).catch(() => null);
  if (!res?.ok) return { configured: false };
  const e = await res.json();
  if (t && e.configured && !e.session) keepToken(null); // the approver session expired
  return e;
}
/** The engine records `by: human:owner` itself; the body names no one. */
export const postApprove = (module: string, scope: string) => approverPost('/api/approve', { module, scope });
export const postRevoke = (module: string, scope: string) => approverPost('/api/revoke', { module, scope });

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

/** §5.4 — one docs tree operation (DOC-14); answers the new tree. */
export async function postDocsTree(op: DocsTreeOp): Promise<{ docs: DocsNode[]; group?: string }> {
  const res = await fetch('/api/docs/tree', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
  if (!res.ok) throw await errOf(res, 'POST /api/docs/tree');
  return (await res.json()) as { docs: DocsNode[]; group?: string };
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

/** `answers`: the thread index of the question answered (default: the item's latest open question). */
export async function postThreadReply(item: string, text: string, answers?: number): Promise<void> {
  const res = await fetch(`/api/work/${encodeURIComponent(item)}/thread`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'human', kind: 'answer', text, ...(answers !== undefined ? { answers } : {}) }),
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
