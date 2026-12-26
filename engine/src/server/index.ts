// HTTP API (node:http, JSON) + optional static viewer + SSE change events.
// Only the hub's own origin (and origins passed in `allowOrigins`) may call it from a browser: any web
// page can reach 127.0.0.1, so a cross-origin write is refused (403) and a cross-origin read gets no CORS header.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WORKSPACE_FILE } from "../core/loader.ts";
import { buildWorkspace, type Built } from "../core/model.ts";
import { approve, revoke } from "../write/approve.ts";
import { checkPasscode, hasPasscode, setPasscode } from "../write/passcode.ts";
import { approverGate, bearer } from "./approver.ts";
import { diffSinceApproval } from "../write/diff.ts";
import { upsertFacet } from "../write/facetfile.ts";
import { WriteError } from "../write/files.ts";
import { addFeedback, resolveFeedback } from "../write/feedback.ts";
import { discardDraft, putDraft, fileDraftWork } from "../write/drafts.ts";
import { askWork, postThread } from "../write/workfile.ts";
import { addInbox, listInbox } from "../write/inbox.ts";
import { importRepo } from "../write/importrepo.ts";
import { ArtifactError, readArtifact } from "../core/artifact.ts";
import { agentsDir, agentsFeed, postAgent } from "../write/agents.ts";
import { parseRequest, queryOf, REQUESTS } from "./requests.ts";
import { attention } from "../write/attention.ts";
import { markSeen, reviewBacklog } from "../write/backlog.ts";
import { usage } from "../write/usage.ts";
import { editDocsTree, type DocsTreeOp } from "../write/doctree.ts";
import { checksFeed, requestChecks } from "../write/checks.ts";
import { removeAnthropicKey, secretsStatus, setAnthropicKey } from "../write/secrets.ts";
import { chatAttachment, chatDir, listChats, postChat, readChat } from "../write/chat.ts";

export interface ServeOptions {
  root: string; port?: number; host?: string; viewerDir?: string; quiet?: boolean;
  /** Extra browser origins allowed to call the API (e.g. a vite dev server), besides the hub's own. */
  allowOrigins?: string[];
  /** Host names the hub answers to besides loopback and the bind address (DNS rebinding guard): its private network name and IP. */
  allowHosts?: string[];
  /** The hub's editor (SPEC §5.3, WI-0015): base URL of openvscode-server, and its connection token file. */
  editorUrl?: string; editorTokenFile?: string;
  /** Body caps in bytes (tests lower them). */
  maxBody?: number; maxInboxBody?: number;
}

/** Default body caps: JSON writes, and a hub note or chat message with up to 4 base64 files (inbox and chat). */
export const BODY_LIMITS = { body: 5_000_000, inbox: 30_000_000 };

class BodyTooLarge extends Error {}

// .devkit/ holds the write lock and, without DEVKIT_DATA, the data dir: only its records/ (LAY-12) is watched
const IGNORED = /(^|[\\/])(build|node_modules|\.git|dist|dist-check|dist-live)([\\/]|$)|(^|[\\/])\.devkit[\\/](?!records([\\/]|$))/;
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json",
};

export function createApp(opts: ServeOptions) {
  let cache: Built | null = null;
  const built = (): Built => (cache ??= buildWorkspace(opts.root));
  const invalidate = () => { cache = null; };
  const clients = new Set<http.ServerResponse>();
  let timer: NodeJS.Timeout | null = null;
  // agent status files (SPEC §4.5) change often and are not part of the model: they get their own `agents`
  // event carrying the whole feed, and never make open viewers reload the model
  let agentTimer: NodeJS.Timeout | null = null;
  const isAgentFile = (file: string) => {
    const dir = path.relative(opts.root, agentsDir(built()));
    return file === dir || file.startsWith(dir + path.sep);
  };
  const agentsChanged = () => {
    if (agentTimer) clearTimeout(agentTimer);
    agentTimer = setTimeout(() => {
      agentTimer = null;
      let feed: unknown;
      try { feed = agentsFeed(built()); } catch { return; }
      const msg = `event: agents\ndata: ${JSON.stringify(feed)}\n\n`;
      for (const c of clients) c.write(msg);
    }, 200);
  };
  // chat threads (SPEC §4.6): their own `chat` event with the thread summaries; no model reload either
  let chatTimer: NodeJS.Timeout | null = null;
  const isChatFile = (file: string) => {
    const dir = path.relative(opts.root, chatDir(built()));
    return file === dir || file.startsWith(dir + path.sep);
  };
  let chatAgent: string | undefined; // the thread that changed (kept across a burst of watcher events)
  const chatChanged = (agent?: string) => {
    if (agent) chatAgent = agent;
    if (chatTimer) clearTimeout(chatTimer);
    chatTimer = setTimeout(() => {
      chatTimer = null;
      const agent = chatAgent;
      chatAgent = undefined;
      let threads: unknown;
      try { threads = listChats(built()); } catch { return; }
      const msg = `event: chat\ndata: ${JSON.stringify({ at: new Date().toISOString(), ...(agent ? { agent } : {}), threads })}\n\n`;
      for (const c of clients) c.write(msg);
    }, 150);
  };
  const changed = (file: string) => {
    if (isAgentFile(file)) return agentsChanged();
    if (isChatFile(file)) return chatChanged(/\.yaml$/.test(file) ? path.basename(file, ".yaml") : undefined);
    invalidate();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const msg = `event: changed\ndata: ${JSON.stringify({ at: new Date().toISOString(), file })}\n\n`;
      for (const c of clients) c.write(msg);
    }, 300);
  };
  const watcher = watchTree(opts.root, changed);
  let importing = false;
  const gate = approverGate();
  /** The only identity an approval records: whoever holds the passcode on the hub (WAY-23). */
  const OWNER = "human:owner";

  const hosts = new Set(["localhost", "127.0.0.1", "::1",
    ...(opts.host && opts.host !== "0.0.0.0" && opts.host !== "::" ? [opts.host] : []),
    ...(opts.allowHosts ?? []), ...(process.env.DEVKIT_ALLOW_HOSTS ?? "").split(",")].map((h) => h.trim().toLowerCase()).filter(Boolean));
  const hostAllowed = (h: string | undefined): boolean => {
    if (!h) return false;
    const name = h.trim().toLowerCase().replace(/^\[([^\]]+)\](:\d+)?$/, "$1").replace(/:\d+$/, "");
    return hosts.has(name);
  };
  const handle = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    // DNS rebinding: a page on evil.example can point its own name at this address; the browser then sends
    // Host: evil.example and an Origin to match. Only answer to names we know (SPEC §4.3).
    if (!hostAllowed(req.headers.host)) return send(res, 403, { error: `host '${req.headers.host ?? ""}' is not one this hub answers to (allow it with --allow-host)` });
    const origin = req.headers.origin;
    const allowed = !origin || origin === `http://${req.headers.host}` || (opts.allowOrigins ?? []).includes(origin);
    if (origin && allowed) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    }
    if (req.method === "OPTIONS") { res.writeHead(allowed ? 204 : 403).end(); return; }
    if (!allowed && req.method !== "GET" && req.method !== "HEAD") return send(res, 403, { error: `origin ${origin} may not write here` });
    // approving is a click on the hub (WAY-23): a browser on its own origin only, never curl, an agent or the CLI
    const fromHub = !!origin && allowed;
    const who = req.socket.remoteAddress ?? "?";
    const session = gate.valid(bearer(req.headers.authorization));
    const approverOnly = (what = "approving", need = "approve needs the passcode"): boolean => {
      if (!fromHub) { send(res, 403, { error: `${what} happens on the hub only (WAY-23)` }); return false; }
      if (!session) { send(res, 401, { error: `${need}: log in on the hub` }); return false; }
      return true;
    };
    let url = new URL("http://x/");
    try {
      url = new URL(req.url ?? "/", "http://x");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); // URIError -> 400 below
      if (parts[0] !== "api") return serveStatic(opts.viewerDir, url.pathname, res);
      const route = `${req.method} /${parts.slice(1).map((p, i) => (i % 2 === 1 ? ":" : p)).join("/")}`;
      switch (route) {
        case "GET /model": return send(res, 200, built().model);
        case "GET /diagnostics": return send(res, 200, built().model.diagnostics);
        case "GET /modules/:": {
          const m = built().model.modules[parts[2] ?? ""];
          return m ? send(res, 200, m) : send(res, 404, { error: `unknown module '${parts[2]}'` });
        }
        case "GET /work/:": {
          const it = built().model.work.items.find((i) => i.id === parts[2]);
          return it ? send(res, 200, it) : send(res, 404, { error: `unknown work item '${parts[2]}'` });
        }
        case "GET /file": {
          // one artifact of a module, read-only (SPEC §5.2): never a path outside the module's artifacts
          try {
            return send(res, 200, readArtifact(built(), url.searchParams.get("module") ?? "", url.searchParams.get("path") ?? ""));
          } catch (e) {
            if (e instanceof ArtifactError) return send(res, e.status, { error: e.message });
            throw e;
          }
        }
        case "GET /agents": return send(res, 200, agentsFeed(built()));
        case "GET /attention": return send(res, 200, attention(built())); // SPEC §4.7
        case "GET /backlog": return send(res, 200, reviewBacklog(built(), parseRequest(REQUESTS.backlogQuery, queryOf(url)).owner)); // SPEC §4.8
        case "GET /usage": return send(res, 200, usage(built(), parseRequest(REQUESTS.usageQuery, queryOf(url)))); // SPEC §4.9; logs: DEVKIT_CLAUDE_LOGS
        case "POST /seen": return send(res, 200, markSeen(built(), parseRequest(REQUESTS.seen, await body(req, opts.maxBody))));
        case "POST /agents": {
          const b = parseRequest(REQUESTS.agent, await body(req, opts.maxBody));
          const agent = postAgent(built(), b);
          agentsChanged(); // the watcher would too; this does not wait for it
          return send(res, 200, { agent });
        }
        case "GET /chat": return send(res, 200, { at: new Date().toISOString(), threads: listChats(built()) });
        case "GET /chat/:":
          return send(res, 200, readChat(built(), parts[2] ?? "", { as: "human", since: parseRequest(REQUESTS.chatQuery, queryOf(url)).since }));
        case "POST /chat/:": {
          const b = parseRequest(REQUESTS.chat, await body(req, opts.maxInboxBody ?? BODY_LIMITS.inbox));
          const message = postChat(built(), parts[2] ?? "", { from: "human", text: b.text, item: b.item, attachments: b.attachments }); // the hub always speaks as the owner
          chatChanged(parts[2]);
          return send(res, 200, { message });
        }
        case "GET /chat/:/files/:": {
          // an attachment (SPEC §4.6): only a file a message of that thread names, from chat/<agent>/ only
          const a = chatAttachment(built(), parts[2] ?? "", parts[4] ?? "");
          if (!a) return send(res, 404, { error: `no attachment '${parts[4]}' in chat '${parts[2]}'` });
          res.writeHead(200, {
            "Content-Type": a.image ? a.type : "application/octet-stream", "Content-Length": a.bytes,
            "Content-Disposition": `${a.image ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
            "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
          });
          fs.createReadStream(a.path).on("error", () => res.destroy()).pipe(res);
          return;
        }
        case "POST /chat/:/read": {
          const t = readChat(built(), parts[2] ?? "", { as: "human", since: Number.MAX_SAFE_INTEGER, markRead: true });
          chatChanged(parts[2]);
          return send(res, 200, { read: t.read, unread: t.unread });
        }
        case "GET /editor": {
          // where the hub's "Open in editor" goes (SPEC §5.3); configured: false when no editor runs
          const base = opts.editorUrl ?? process.env.DEVKIT_EDITOR_URL;
          if (!base) return send(res, 200, { configured: false });
          // WI-0077: the link and its token only to a passcode session (the bearer token of /api/approver/login)
          if (!session) return send(res, 200, { configured: true, session: false });
          const tokenFile = opts.editorTokenFile ?? process.env.DEVKIT_EDITOR_TOKEN_FILE;
          let token: string | undefined;
          try { token = tokenFile ? fs.readFileSync(tokenFile, "utf8").trim() || undefined : undefined; } catch { /* no token file */ }
          return send(res, 200, { configured: true, session: true, url: base.replace(/\/+$/, ""), root: opts.root, ...(token ? { token } : {}) });
        }
        case "GET /diff":
          return send(res, 200, diffSinceApproval(built(), url.searchParams.get("module") ?? "", url.searchParams.get("path") ?? ""));
        case "GET /events": {
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
          res.write(`event: hello\ndata: {}\n\n`);
          clients.add(res);
          req.on("close", () => clients.delete(res));
          return;
        }
        case "GET /approver":
          return send(res, 200, { passcode: hasPasscode(opts.root), session: gate.valid(bearer(req.headers.authorization)) });
        case "POST /approver/:": {
          // the passcode is set once and logged in with, from the hub only; it is never echoed or logged
          if (!fromHub) return send(res, 403, { error: "the passcode is entered on the hub only (WAY-23)" });
          if (parts[2] === "setup") {
            const b = parseRequest(REQUESTS.passcodeSetup, await body(req, opts.maxBody));
            if (hasPasscode(opts.root)) return send(res, 409, { error: "a passcode is already set" });
            await setPasscode(opts.root, b.passcode, b.confirm);
            return send(res, 200, gate.issue(who));
          }
          if (parts[2] !== "login") return send(res, 404, { error: `no route ${req.method} ${url.pathname}` });
          const wait = gate.wait(who);
          if (wait) { res.setHeader("Retry-After", String(wait)); return send(res, 429, { error: `too many wrong passcodes; try again in ${wait} s` }); }
          const b = parseRequest(REQUESTS.passcodeLogin, await body(req, opts.maxBody));
          if (!hasPasscode(opts.root)) return send(res, 409, { error: "no passcode is set yet: create one on the hub" });
          if (await checkPasscode(opts.root, b.passcode)) return send(res, 200, gate.issue(who));
          gate.failed(who);
          const now = gate.wait(who);
          if (now) { res.setHeader("Retry-After", String(now)); return send(res, 429, { error: `too many wrong passcodes; try again in ${now} s` }); }
          return send(res, 401, { error: "wrong passcode" });
        }
        case "POST /approve": {
          if (!approverOnly()) return;
          const b = parseRequest(REQUESTS.approve, await body(req, opts.maxBody));
          const out = approve(built(), b.module, { scope: b.scope, by: OWNER }); // never a `by` from the body
          changed("reviews"); // marks live outside the watched tree: tell open viewers ourselves
          return send(res, 200, { approvals: out });
        }
        case "POST /revoke": {
          if (!approverOnly()) return;
          const b = parseRequest(REQUESTS.approve, await body(req, opts.maxBody));
          const out = revoke(built(), b.module, { scope: b.scope });
          changed("reviews");
          return send(res, 200, { revoked: out });
        }
        case "GET /checks": return send(res, 200, checksFeed(built())); // SPEC §4.12
        case "POST /checks/:": {
          // the owner's "run the checks" (SPEC §4.12): queued for the director; a click on the hub, never an agent
          if (parts[2] !== "request") return send(res, 404, { error: `no route ${req.method} ${url.pathname}` });
          if (!fromHub) return send(res, 403, { error: "checks are asked for on the hub only" });
          const b = parseRequest(REQUESTS.checksRequest, await body(req, opts.maxBody));
          return send(res, 200, requestChecks(built(), b));
        }
        case "GET /secrets": return send(res, 200, secretsStatus(opts.root)); // SPEC §4.13: never the key
        case "POST /secrets/:":
        case "DELETE /secrets/:": {
          if (parts[2] !== "anthropic-key") return send(res, 404, { error: `no route ${req.method} ${url.pathname}` });
          if (!approverOnly("entering a key", "the API key needs the passcode")) return;
          if (req.method === "DELETE") return send(res, 200, { removed: removeAnthropicKey(opts.root), ...secretsStatus(opts.root) });
          const b = parseRequest(REQUESTS.anthropicKey, await body(req, opts.maxBody));
          return send(res, 200, setAnthropicKey(opts.root, b.key));
        }
        case "POST /feedback": {
          const b = parseRequest(REQUESTS.feedback, await body(req, opts.maxBody));
          const item = addFeedback(built(), { module: b.module, facet: b.facet, block: b.block, text: b.text, by: "human" });
          invalidate();
          return send(res, 200, { item });
        }
        case "POST /feedback/:": {
          if (parts[2] !== "resolve") return send(res, 404, { error: `no route ${req.method} ${url.pathname}` });
          const b = parseRequest(REQUESTS.resolve, await body(req, opts.maxBody));
          const item = resolveFeedback(built(), { module: b.module, id: b.id, resolution: b.resolution, by: "human" });
          invalidate();
          return send(res, 200, { item });
        }
        case "PUT /drafts": {
          const b = parseRequest(REQUESTS.draft, await body(req, opts.maxBody));
          const draft = putDraft(built(), b.module, b.facet, b.draft);
          invalidate();
          // DIA-12: a saved sketch waits for an agent in a work item, filed once per facet
          const item = draft ? fileDraftWork(built(), b.module, b.facet) : null;
          if (item) invalidate();
          return send(res, 200, { draft, item });
        }
        case "DELETE /drafts": {
          const q = parseRequest(REQUESTS.moduleFacetQuery, queryOf(url));
          const removed = discardDraft(built(), q.module, q.facet);
          invalidate();
          return send(res, 200, { removed });
        }
        case "POST /ask": {
          // point and tell (SPEC §4.4): a sentence on a place becomes a work item, or an entry on an open one
          const b = parseRequest(REQUESTS.ask, await body(req, opts.maxBody));
          const out = askWork(built(), { module: b.module, facet: b.facet, block: b.block, text: b.text, item: b.item, from: b.from });
          invalidate();
          return send(res, 200, out);
        }
        case "POST /inbox": {
          // the hub's feedback button (SPEC §4.2): a note on picked elements, with pasted images, for the director
          const b = parseRequest(REQUESTS.inbox, await body(req, opts.maxInboxBody ?? BODY_LIMITS.inbox));
          const entry = addInbox(built(), b);
          return send(res, 200, { entry });
        }
        case "POST /import": {
          // the hub's "import a repo" (SPEC §1.3): a server-side clone into this workspace, started by the owner
          if (importing) return send(res, 409, { error: "an import is already running" });
          const b = parseRequest(REQUESTS.import, await body(req, opts.maxBody));
          importing = true;
          try {
            const result = await importRepo(built(), { url: b.url, id: b.id, path: b.path, branch: b.branch }); // never allowFile over HTTP
            changed(WORKSPACE_FILE);
            return send(res, 200, result);
          } finally { importing = false; }
        }
        case "GET /inbox":
          return send(res, 200, listInbox(built(), parseRequest(REQUESTS.inboxQuery, queryOf(url)).status));
        case "POST /work/:/thread": {
          const b = parseRequest(REQUESTS.thread, await body(req, opts.maxBody));
          const entry = postThread(built(), parts[2] ?? "", b);
          invalidate();
          return send(res, 200, { entry });
        }
        case "POST /docs/:": {
          // DOC-14, SPEC §5.4: arrange the docs tree from the hub (own origin only, as every write above)
          if (parts[2] !== "tree") return send(res, 404, { error: `no route ${req.method} ${url.pathname}` });
          const b = parseRequest(REQUESTS.docsTree, await body(req, opts.maxBody));
          const out = editDocsTree(built(), b as DocsTreeOp);
          invalidate();
          return send(res, 200, { ...out, docs: built().model.docs });
        }
        case "PUT /modules/:/facets/:": {
          const out = upsertFacet(built(), parts[2] ?? "", parts[4] ?? "", parseRequest(REQUESTS.facet, await body(req, opts.maxBody)));
          invalidate();
          return send(res, 200, { written: [out.file, out.layoutFile].filter(Boolean).map((f) => path.relative(opts.root, f!)) });
        }
        default: return send(res, 404, { error: `no route ${req.method} ${url.pathname}` });
      }
    } catch (e) {
      if (e instanceof BodyTooLarge) {
        res.setHeader("Connection", "close");
        res.on("finish", () => req.destroy());
        return send(res, 413, { error: e.message });
      }
      if (e instanceof WriteError || e instanceof SyntaxError || e instanceof URIError || e instanceof TypeError && /Invalid URL/.test(e.message))
        return send(res, 400, { error: e.message });
      return send(res, 500, { error: (e as Error).message });
    }
  };
  // last line of defence: no handler may take the server down
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      try {
        if (!res.headersSent) send(res, 500, { error: (e as Error)?.message ?? "internal error" });
        else res.destroy();
      } catch { res.destroy(); }
    });
  });
  server.on("close", () => { watcher.close(); if (agentTimer) clearTimeout(agentTimer); if (chatTimer) clearTimeout(chatTimer); for (const c of clients) c.end(); });
  return { server, invalidate };
}

export function serve(opts: ServeOptions): Promise<http.Server> {
  const { server } = createApp(opts);
  return new Promise((resolve) => server.listen(opts.port ?? 4477, opts.host ?? "127.0.0.1", () => {
    const a = server.address();
    if (!opts.quiet) console.log(`devkit: serving ${opts.root} on http://${opts.host ?? "127.0.0.1"}:${typeof a === "object" && a ? a.port : opts.port}${opts.viewerDir ? ` (viewer: ${opts.viewerDir})` : ""}`);
    resolve(server);
  }));
}

function send(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

/** Read a JSON body; past `max` bytes stop reading and reject with BodyTooLarge (answered 413, then the socket is closed). */
function body(req: http.IncomingMessage, max = BODY_LIMITS.body): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const declared = Number(req.headers["content-length"] ?? 0);
    const tooLarge = () => { req.removeAllListeners("data"); req.removeAllListeners("end"); req.pause(); reject(new BodyTooLarge(`body is over ${max} bytes`)); };
    if (declared > max) return tooLarge();
    req.on("data", (d: Buffer) => { size += d.length; if (size > max) return tooLarge(); chunks.push(d); });
    req.on("end", () => {
      const s = Buffer.concat(chunks).toString("utf8");
      try { resolve(s ? JSON.parse(s) : {}); } catch { reject(new WriteError("body is not valid JSON")); }
    });
  });
}

function serveStatic(dir: string | undefined, urlPath: string, res: http.ServerResponse): void {
  if (!dir) return send(res, 404, { error: "no viewer configured (use --viewer <dist>)" });
  const base = path.resolve(dir);
  let file = path.resolve(base, "." + decodeURIComponent(urlPath));
  const rel = path.relative(base, file);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) return send(res, 403, { error: "forbidden" });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    const idx = path.join(file, "index.html");
    file = fs.existsSync(idx) ? idx : path.join(dir, "index.html"); // SPA fallback
  }
  if (!fs.existsSync(file)) return send(res, 404, { error: "not found" });
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
}

/** Watch a directory tree (one non-recursive watcher per dir), skipping build/, node_modules/, .git/, dist/ and .devkit/ except its records/. */
export function watchTree(root: string, onChange: (file: string) => void): { close(): void } {
  const watchers = new Map<string, fs.FSWatcher>();
  const add = (dir: string) => {
    if (watchers.has(dir) || IGNORED.test(path.relative(root, dir))) return;
    try {
      const w = fs.watch(dir, (_ev, name) => {
        const full = name ? path.join(dir, name.toString()) : dir;
        const rel = path.relative(root, full);
        if (IGNORED.test(rel) || /\.tmp-\d+$/.test(rel)) return;
        try { if (fs.statSync(full).isDirectory()) add(full); } catch { /* deleted */ }
        onChange(rel);
      });
      w.on("error", () => { watchers.delete(dir); });
      watchers.set(dir, w);
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) add(path.join(dir, e.name));
    } catch { /* unreadable dir */ }
  };
  add(root);
  return { close: () => { for (const w of watchers.values()) w.close(); watchers.clear(); } };
}
