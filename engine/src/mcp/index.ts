// MCP server (stdio): the agent front door. Every call rebuilds the model from files,
// so agents always see what is on disk. Agents may read, verify, edit facets and talk in
// work threads — but cannot approve (approvals are a human act).
import path from "node:path";
import { agentsFeed, beatAgent, logAgent, postAgent } from "../write/agents.ts";
import { listChats, postChat, readChat } from "../write/chat.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { buildWorkspace } from "../core/model.ts";
import { openQuestions } from "../core/work.ts";
import { upsertFacet } from "../write/facetfile.ts";
import { postThread, setItemSources } from "../write/workfile.ts";
import { resolveFeedback } from "../write/feedback.ts";
import { discardDraft } from "../write/drafts.ts";
import { fileInbox, inboxDir, listInbox } from "../write/inbox.ts";
import { verifyModule } from "../write/verify.ts";
import { editDocsTree, type DocsTreeOp } from "../write/doctree.ts";
import type { DocsNode } from "../core/types.ts";

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const ok = (x: unknown): Result => ({ content: [{ type: "text", text: JSON.stringify(x) }] });
const fail = (msg: string): Result => ({ content: [{ type: "text", text: JSON.stringify({ error: msg }) }], isError: true });
const guard = <A>(fn: (a: A) => unknown | Promise<unknown>) => async (a: A): Promise<Result> => {
  try { return ok(await fn(a)); } catch (e) { return fail((e as Error).message); }
};

export function createMcpServer(root: string): McpServer {
  const server = new McpServer({ name: "devkit", version: "0.1.0" });
  const model = () => buildWorkspace(root).model;
  const mod = (id: string) => {
    const m = model().modules[id];
    if (!m) throw new Error(`unknown module '${id}' (use devkit_list_modules)`);
    return m;
  };

  server.registerTool("devkit_list_modules", {
    description: "List modules (id, title, kind, layer, parent, status, summary). Start here to find the module you need; filter by layer (foundation|platform|product|workspace), kind (driver, interface, ...) or parent module id.",
    inputSchema: { layer: z.string().optional(), kind: z.string().optional(), parent: z.string().optional() },
  }, guard(({ layer, kind, parent }) => Object.values(model().modules)
    .filter((m) => (!layer || m.layer === layer) && (!kind || m.kind === kind) && (!parent || m.parent === parent))
    .map((m) => ({ id: m.id, title: m.title, kind: m.kind, layer: m.layer, parent: m.parent, status: m.status, summary: m.summary }))));

  server.registerTool("devkit_get_module", {
    description: "Get one module's manifest view: interfaces (provides/requires/implements), artifacts, requirements, tests with results, verify envs, status, children, and the list of its facets (without nodes). Use before changing a module, to learn its contract.",
    inputSchema: { module: z.string() },
  }, guard(({ module }) => {
    const { facets, artifacts, ...rest } = mod(module);
    return { ...rest, artifacts: artifacts.map((a) => ({ role: a.role, path: a.path })),
      facets: facets.map((f) => ({ id: f.id, viewpoint: f.viewpoint, title: f.title, derived: f.derived, nodes: f.nodes.length })) };
  }));

  server.registerTool("devkit_get_facet", {
    description: "Get one facet (view) of a module with all nodes and edges, e.g. its authored 'runtime' flow or derived 'overview', 'interfaces', 'requirements', 'tests', 'anatomy'. Use to understand design intent before writing code; nodes with `module`/`facet` are drill targets.",
    inputSchema: { module: z.string(), facet: z.string() },
  }, guard(({ module, facet }) => {
    const f = mod(module).facets.find((x) => x.id === facet);
    if (!f) throw new Error(`module ${module} has no facet '${facet}'`);
    return f;
  }));

  server.registerTool("devkit_status", {
    description: "Verification status per module and env (verified|stale|failed|unverified) plus approval. Use after changing files to see what became stale and needs devkit_verify.",
    inputSchema: { module: z.string().optional() },
  }, guard(({ module }) => Object.values(model().modules).filter((m) => !module || m.id === module)
    .map((m) => ({ id: m.id, status: m.status, approved: m.approved, hash: m.hash.slice(0, 19), envs: Object.fromEntries(m.verify.map((e) => [e.env, e.status])) }))));

  server.registerTool("devkit_validate", {
    description: "Validate the whole workspace (schemas, references, hashes, traceability, work rules). Returns diagnostics; run it after every edit and fix errors you introduced.",
    inputSchema: { level: z.enum(["error", "warn", "info"]).optional().describe("minimum level, default warn"), module: z.string().optional() },
  }, guard(({ level, module }) => {
    const min = { error: 0, warn: 1, info: 2 }[level ?? "warn"];
    const d = model().diagnostics.filter((x) => ({ error: 0, warn: 1, info: 2 })[x.level] <= min && (!module || x.module === module));
    return { errors: d.filter((x) => x.level === "error").length, diagnostics: d };
  }));

  server.registerTool("devkit_upsert_facet", {
    description: "Create or replace an authored facet of a module (writes <module>/facets/<id>.facet.yaml after validation). Use to record design intent (runtime flow, workflow). Send the whole facet: {viewpoint, title, summary?, direction?, nodes:[{id,kind,label,detail?,module?,facet?,source?,group?,tags?}], edges:[{from,to,kind,label?}]}. Keep labels short; explain in detail. Changing a facet makes block approvals 'changed'.",
    inputSchema: { module: z.string(), facet: z.string(), body: z.record(z.string(), z.unknown()) },
  }, guard(({ module, facet, body }) => {
    const out = upsertFacet(buildWorkspace(root), module, facet, body);
    return { written: out.file, diagnostics: model().diagnostics.filter((d) => d.module === module && d.level !== "info") };
  }));

  server.registerTool("devkit_verify", {
    description: "Run a module's non-manual verify envs and record per-case results in its traveler. Unchanged modules (env already verified for the current closure) are skipped unless force=true. Use after changing code or tests.",
    inputSchema: { module: z.string(), env: z.string().optional(), force: z.boolean().optional() },
  }, guard(async ({ module, env, force }) => (await verifyModule(buildWorkspace(root), module, { env, force }))
    .map((o) => ({ ...o, output: o.outcome === "fail" ? o.output?.slice(-2000) : undefined }))));

  // WAY-5, WAY-23: agents never approve. The tool stays so an agent that looks for it gets the reason, not silence.
  server.registerTool("devkit_approve", {
    description: "Agents cannot approve. This tool always refuses, whatever `by` says: only the owner approves or revokes, by a click on the hub after entering the passcode (WAY-23). Ask the owner in the work thread instead.",
    inputSchema: { module: z.string().optional(), scope: z.string().optional(), by: z.string().optional() },
  }, guard(() => {
    throw new Error("refused: agents cannot approve over MCP; ask the owner to approve on the hub (click plus passcode, WAY-23)");
  }));

  server.registerTool("devkit_work_list", {
    description: "List work items (id, title, type, status, release, touches, owner, open question count). Use to find your assigned work; filter by status, release, owner or touched module.",
    inputSchema: { status: z.string().optional(), release: z.string().optional(), owner: z.string().optional(), module: z.string().optional() },
  }, guard(({ status, release, owner, module }) => {
    const { items, releases } = model().work;
    return {
      releases: releases.map((r) => ({ id: r.id, title: r.title, status: r.status, items: r.items })),
      items: items.filter((i) => (!status || i.status === status) && (!release || i.release === release) && (!owner || i.owner === owner) && (!module || i.touches?.includes(module)))
        .map((i) => ({ id: i.id, title: i.title, type: i.type, status: i.status, release: i.release, touches: i.touches, owner: i.owner, openQuestions: openQuestions([i]).length })),
    };
  }));

  server.registerTool("devkit_work_get", {
    description: "Get one work item with its full thread (the focused conversation for that item). Read it before working on the item.",
    inputSchema: { id: z.string() },
  }, guard(({ id }) => {
    const it = model().work.items.find((i) => i.id === id);
    if (!it) throw new Error(`unknown work item '${id}'`);
    return it;
  }));

  server.registerTool("devkit_work_post", {
    description: "Append an entry to a work item's thread. kind: note (progress), question (blocks on a human; stays open until answered), answer (closes the latest open question, or the one at index `answers`), decision, status. Use your agent identity as `from` (e.g. 'agent:fw-worker').",
    inputSchema: { id: z.string(), from: z.string(), kind: z.string(), text: z.string(), open: z.boolean().optional(), answers: z.number().int().optional() },
  }, guard(({ id, ...entry }) => postThread(buildWorkspace(root), id, entry)));

  server.registerTool("devkit_work_report", {
    description: "Post a progress report on a work item (WRK-11): what you did, what is next, and in `files` every file you created or changed (paths relative to the workspace root), so the owner finds it in the hub's progress panel and 'while you were away' digest. Report in the item's thread, never only in chat.",
    inputSchema: { id: z.string(), from: z.string(), text: z.string(), files: z.array(z.string()).optional() },
  }, guard(({ id, from, text, files }) => postThread(buildWorkspace(root), id, { from, kind: "report", text, files })));

  server.registerTool("devkit_work_from", {
    description: "Record where a work item came from (WRK-20): the owner's chat message ({chat: \"<agent>#<message id>\"}), inbox note ({inbox: \"IN-...\"}) or feedback entry ({feedback: \"FB-...\"}) you made it from, so the owner sees the item and its status on that message. Adds to the item's `from` (each source once); replace: true sets the whole list ([] clears it). Every source must exist. Filing an inbox note with devkit_inbox_file records it for you.",
    inputSchema: { id: z.string(), from: z.array(z.record(z.string(), z.string())), replace: z.boolean().optional() },
  }, guard(({ id, from, replace }) => ({ id, from: setItemSources(buildWorkspace(root), id, from, { replace }) })));

  server.registerTool("devkit_work_open_questions", {
    description: "List open questions across work items (item, thread index, from, text). Use to see what is waiting on an answer before starting or resuming work.",
    inputSchema: { release: z.string().optional() },
  }, guard(({ release }) => openQuestions(model().work.items.filter((i) => !release || i.release === release))));

  server.registerTool("devkit_feedback_list", {
    description: "List feedback humans left on modules and blocks (id, module, facet, block, text, status, resolution). Feedback lives in each module's feedback.yaml in its own repo. It is feedback, not an order: weigh it, act on it inside planned work, then resolve it with devkit_feedback_resolve. Default: open items only.",
    inputSchema: { status: z.enum(["open", "resolved", "all"]).optional(), module: z.string().optional() },
  }, guard(({ status, module }) => model().feedback.filter((f) => (status === "all" || f.status === (status ?? "open")) && (!module || f.module === module))));

  server.registerTool("devkit_feedback_resolve", {
    description: "Mark one feedback item resolved, with a `resolution` saying what you changed (or why nothing changed). Writes the module's feedback.yaml.",
    inputSchema: { module: z.string(), id: z.string(), resolution: z.string() },
  }, guard(({ module, id, resolution }) => resolveFeedback(buildWorkspace(root), { module, id, resolution, by: "agent" })));

  // DOC-14: the owner arranges the docs; agents read and place docs in the same tree, so both share one structure
  const outline = (nodes: DocsNode[]): unknown[] => nodes.map((n) => n.kind === "doc"
    ? { doc: n.path, title: n.title, module: n.module }
    : { group: n.id, title: n.title, tree: n.tree, items: outline(n.children) });
  server.registerTool("devkit_docs_tree", {
    description: "The docs tree the owner arranged (DOC-14): groups of any depth, each doc a markdown path relative to the workspace root; repo trees nest in it, docs placed nowhere sit in Unsorted (tree null). Read it to find where a doc belongs. Without op: the outline (no text; read the files). With op, one change: create {tree, title, parent?, index?}, rename {tree, group, title}, move {tree, group | doc, parent?, index?} (moving a doc into a tree places it), remove {tree, group | doc} (a removed group's entries move up). tree is \"workspace\" or a repo id; a repo tree holds only docs inside that repo; parent \"\" or none is the top level. Put a new doc where the owner would look for it, never rearrange his groups unasked.",
    inputSchema: {
      op: z.enum(["create", "rename", "move", "remove"]).optional(), tree: z.string().optional(), title: z.string().optional(),
      group: z.string().optional(), doc: z.string().optional(), parent: z.string().optional(), index: z.number().int().min(0).optional(),
    },
  }, guard(({ op, tree, ...rest }) => {
    if (!op) return outline(model().docs);
    return editDocsTree(buildWorkspace(root), { op, tree: tree ?? "", ...rest } as DocsTreeOp);
  }));

  server.registerTool("devkit_drafts_list", {
    description: "List canvas drafts: sketches a human made on a facet (added, edited, removed blocks and links), kept beside the facet as <facet>.draft.yaml. Each one waits for an agent to formalize it (DIA-9).",
    inputSchema: { module: z.string().optional() },
  }, guard(({ module }) => Object.values(model().modules).filter((m) => !module || m.id === module)
    .flatMap((m) => m.facets.filter((f) => f.draft).map((f) => ({ module: m.id, facet: f.id, updated: f.draft!.updated, nodeOps: f.draft!.nodes?.length ?? 0, edgeOps: f.draft!.edges?.length ?? 0 })))));

  server.registerTool("devkit_draft_get", {
    description: "Get one draft with the current facet it applies to. To formalize: check the sketch against the foundation (DOC-*, DIA-*), fix scope, flow and wording, write the facet with devkit_upsert_facet and the block text into its markdown (doc:), then call devkit_draft_discard. Never approve the result; the human reviews the changed blocks.",
    inputSchema: { module: z.string(), facet: z.string() },
  }, guard(({ module, facet }) => {
    const f = mod(module).facets.find((x) => x.id === facet);
    if (!f) throw new Error(`module ${module} has no facet '${facet}'`);
    if (!f.draft) throw new Error(`facet ${module}#${facet} has no draft`);
    const { draft, ...current } = f;
    return { draft, facet: current };
  }));

  server.registerTool("devkit_draft_discard", {
    description: "Delete a facet's draft once it is formalized (or the human withdrew it).",
    inputSchema: { module: z.string(), facet: z.string() },
  }, guard(({ module, facet }) => ({ removed: discardDraft(buildWorkspace(root), module, facet) })));

  server.registerTool("devkit_inbox_list", {
    description: "List the director's inbox: notes the owner left from the hub's feedback button about picked elements (blocks, modules, facets, items, docs, any page element), with pasted images stored beside each entry. Director only: turn each into work items where they belong (tool feedback to the dev kit, WAY-14), then mark it with devkit_inbox_file. Default: new entries only.",
    inputSchema: { status: z.enum(["new", "filed", "all"]).optional() },
  }, guard(({ status }) => {
    const b = buildWorkspace(root);
    const dir = inboxDir(b);
    return listInbox(b, status ?? "new").map((e) => ({ ...e, imageFiles: (e.images ?? []).map((f) => path.relative(root, path.join(dir, f))) }));
  }));

  server.registerTool("devkit_inbox_file", {
    description: "Mark an inbox entry filed once you made work items from it: give the work item ids in `items`, or a `note` saying why none was needed. Each existing item in `items` gets {inbox: <id>} in its `from` (WRK-20). The entry and its images stay in the inbox as the record.",
    inputSchema: { id: z.string(), items: z.array(z.string()).optional(), note: z.string().optional() },
  }, guard(({ id, items, note }) => fileInbox(buildWorkspace(root), { id, items, note, by: "agent" })));

  server.registerTool("devkit_chat", {
    description: "Your chat with the owner in the hub (WI-0018). `agent` is your agent name (as in devkit_agent). Without `text`: returns the messages you have not read yet (all, with all: true) and marks them read. With `text`: posts your answer (optionally about a work `item`). With list: true: every thread with its unread counts (for the director). Check it when you start, between steps, and before you stop.",
    inputSchema: {
      agent: z.string().optional(), text: z.string().optional(), item: z.string().optional(),
      all: z.boolean().optional(), list: z.boolean().optional(),
    },
  }, guard(({ agent, text, item, all, list }) => {
    const b = buildWorkspace(root);
    if (list) return listChats(b);
    if (text !== undefined) return postChat(b, agent ?? "", { from: "agent", text, item });
    const mark = readChat(b, agent ?? "", { as: "agent" }).read.agent; // what you had seen before this call
    const t = readChat(b, agent ?? "", { as: "agent", markRead: true });
    return all ? t : { ...t, messages: t.messages.filter((m) => m.id > mark) };
  }));

  server.registerTool("devkit_agent", {
    description: "Report your live status to the hub (WRK-14): call it when you start (state running, your role and work item), whenever what you are doing changes, when you wait on someone (state waiting, say on what in `doing`), and when you finish (state done). `id` is your agent name, stable for the session. Without arguments other than id it just refreshes your last report time. Returns your status; `list: true` returns every agent and the releases being worked on instead.",
    inputSchema: {
      id: z.string().optional(), role: z.string().optional(), item: z.string().optional(), release: z.string().optional(),
      doing: z.string().optional(), state: z.enum(["running", "waiting", "done"]).optional(), list: z.boolean().optional(),
      log: z.string().optional(), kind: z.enum(["step", "read", "run", "spawn", "done"]).optional(), beat: z.boolean().optional(),
    },
  }, guard(({ id, role, item, release, doing, state, list, log, kind, beat }) => {
    const b = buildWorkspace(root);
    if (list) return agentsFeed(b);
    if (log !== undefined) return logAgent(b, { id: id ?? "", text: log, kind });   // live activity line (last 200 kept)
    if (beat) return beatAgent(b, id ?? "");                                         // heartbeat: `updated` only
    return postAgent(b, { id: id ?? "", role, item, release, doing, state });
  }));

  return server;
}

export async function runMcpStdio(root: string): Promise<void> {
  await createMcpServer(root).connect(new StdioServerTransport());
}
