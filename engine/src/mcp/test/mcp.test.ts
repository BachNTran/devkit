import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { tempCopy } from "../../../test/helpers.ts";
import { createMcpServer } from "../index.ts";

async function connect() {
  const root = tempCopy();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(root).connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean };
    return { error: !!r.isError, data: JSON.parse(r.content[0].text) };
  };
  return { root, client, call };
}

describe("mcp", () => {
  it("ENG-TC-401 lists exactly the contract tools, each with a description", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "devkit_agent", "devkit_approve", "devkit_chat", "devkit_docs_tree", "devkit_draft_discard", "devkit_draft_get", "devkit_drafts_list", "devkit_feedback_list", "devkit_feedback_resolve",
      "devkit_get_facet", "devkit_get_module", "devkit_inbox_file", "devkit_inbox_list", "devkit_list_modules", "devkit_status", "devkit_upsert_facet",
      "devkit_validate", "devkit_verify", "devkit_work_from", "devkit_work_get", "devkit_work_list", "devkit_work_open_questions", "devkit_work_post", "devkit_work_report"]);
    for (const t of tools) expect(t.description!.length).toBeGreaterThan(40);
    expect(tools.find((t) => t.name === "devkit_approve")!.description).toMatch(/Agents cannot approve/);
  });

  it("ENG-TC-402 reads modules, facets, status, diagnostics and work", async () => {
    const { call } = await connect();
    expect((await call("devkit_list_modules", { parent: "plat" })).data.map((m: { id: string }) => m.id)).toEqual(["plat.drv", "plat.hal", "plat.port"]);
    const mod = (await call("devkit_get_module", { module: "plat.drv" })).data;
    expect(mod.facets[0]).toEqual({ id: "runtime", viewpoint: "runtime", title: "Runtime · api sensor_read()", derived: false, nodes: 8 });
    expect((await call("devkit_get_facet", { module: "plat.drv", facet: "tests" })).data.derived).toBe(true);
    expect((await call("devkit_get_facet", { module: "plat.drv", facet: "nope" })).error).toBe(true);
    expect((await call("devkit_status", { module: "plat.drv" })).data[0].envs).toEqual({ host: "unverified", "hw:bench": "unverified" });
    expect((await call("devkit_validate")).data.errors).toBe(0);
    expect((await call("devkit_work_list", { module: "prod.app" })).data.items.map((i: { id: string }) => i.id)).toEqual(["WI-0002"]);
    expect((await call("devkit_work_get", { id: "WI-0001" })).data.thread).toHaveLength(2);
    expect((await call("devkit_work_open_questions")).data).toEqual([expect.objectContaining({ item: "WI-0001", index: 1 })]);
  });

  it("ENG-TC-403 writes: verify (then skipped), upsert facet, thread post; approve refuses agents", async () => {
    const { call } = await connect();
    expect((await call("devkit_verify", { module: "plat.drv" })).data[0]).toMatchObject({ env: "host", outcome: "pass" });
    expect((await call("devkit_verify", { module: "plat.drv" })).data[0]).toMatchObject({ outcome: "skipped" });
    const up = await call("devkit_upsert_facet", { module: "prod.app", facet: "boot",
      body: { viewpoint: "runtime", title: "Boot", nodes: [{ id: "a", kind: "start", label: "A" }, { id: "b", kind: "end", label: "B" }], edges: [{ from: "a", to: "b", kind: "flow" }] } });
    expect(up.error).toBe(false);
    expect((await call("devkit_upsert_facet", { module: "prod.app", facet: "bad", body: { nodes: [] } })).error).toBe(true);
    await call("devkit_work_post", { id: "WI-0001", from: "agent:worker", kind: "answer", text: "using 0x31" });
    expect((await call("devkit_work_open_questions")).data).toEqual([]);
    const refused = await call("devkit_approve", { module: "plat.drv", by: "agent:worker" });
    expect(refused.error).toBe(true);
    expect(refused.data.error).toMatch(/agents cannot approve/);
  });

  it("ENG-TC-409 devkit_approve refuses every call, even one that names a human", async () => {
    const { root, call } = await connect();
    for (const by of ["human:dev", "human:owner", "owner", "agent:worker"]) {
      const r = await call("devkit_approve", { module: "plat.drv", by });
      expect(r.error).toBe(true);
      expect(r.data.error).toMatch(/agents cannot approve.*hub.*passcode/i);
    }
    expect((await call("devkit_status", { module: "plat.drv" })).data[0].approved).toBe(false);
    expect(fs.existsSync(path.join(root, ".devkit/reviews.json"))).toBe(false);
  });
  it("ENG-TC-404 lists and resolves feedback; lists, reads and discards drafts", async () => {
    const { root, call } = await connect();
    fs.writeFileSync(path.join(root, "plat/drv/feedback.yaml"), "devkit: 1\nmodule: plat.drv\nitems:\n  - { id: FB-20261219-a1b2, at: '2026-12-19T10:00:00Z', by: human, block: cmd, facet: runtime, text: Name the retry limit, status: open }\n");
    fs.writeFileSync(path.join(root, "plat/drv/facets/runtime.draft.yaml"), "devkit: 1\nfacet: runtime\nnodes:\n  - { op: add, id: d-1, kind: step, label: Check CRC }\n");
    expect((await call("devkit_feedback_list")).data.map((f: { id: string }) => f.id)).toEqual(["FB-20261219-a1b2"]);
    expect((await call("devkit_feedback_resolve", { module: "plat.drv", id: "FB-20261219-a1b2", resolution: "" })).error).toBe(true);
    expect((await call("devkit_feedback_resolve", { module: "plat.drv", id: "FB-20261219-a1b2", resolution: "Named it RETRY_MAX" })).data.status).toBe("resolved");
    expect((await call("devkit_feedback_list")).data).toEqual([]);
    expect((await call("devkit_drafts_list")).data).toEqual([expect.objectContaining({ module: "plat.drv", facet: "runtime", nodeOps: 1, edgeOps: 0 })]);
    expect((await call("devkit_draft_get", { module: "plat.drv", facet: "runtime" })).data.draft.nodes[0].label).toBe("Check CRC");
    expect((await call("devkit_draft_discard", { module: "plat.drv", facet: "runtime" })).data.removed).toBe(true);
    expect((await call("devkit_drafts_list")).data).toEqual([]);
  });
  it("ENG-TC-405 lists the inbox (with image paths) and files an entry", async () => {
    const { root, call } = await connect();
    fs.mkdirSync(path.join(root, ".devkit/records/inbox"), { recursive: true });
    fs.writeFileSync(path.join(root, ".devkit/records/inbox/IN-20261219-a1b2.yaml"), "devkit: 1\nid: IN-20261219-a1b2\nat: '2026-12-19T10:00:00Z'\nby: human\nstatus: new\ntext: Merge these\ntargets: [{ kind: block, module: plat.drv, facet: runtime, block: cmd }]\nimages: [IN-20261219-a1b2-1.png]\n");
    const list = (await call("devkit_inbox_list")).data;
    expect(list).toEqual([expect.objectContaining({ id: "IN-20261219-a1b2", imageFiles: [".devkit/records/inbox/IN-20261219-a1b2-1.png"] })]);
    expect((await call("devkit_inbox_file", { id: "IN-20261219-a1b2" })).error).toBe(true);
    expect((await call("devkit_inbox_file", { id: "IN-20261219-a1b2", items: ["WI-0007"] })).data.status).toBe("filed");
    expect((await call("devkit_inbox_list")).data).toEqual([]);
    expect((await call("devkit_inbox_list", { status: "all" })).data).toHaveLength(1);
  });
  it("ENG-TC-406 an agent posts a progress report with its files", async () => {
    const { call } = await connect();
    const r = await call("devkit_work_report", { id: "WI-0001", from: "agent:worker", text: "CRC check in; tests next.", files: ["plat/drv/src/drv.c"] });
    expect(r.data).toMatchObject({ kind: "report", files: ["plat/drv/src/drv.c"] });
    expect((await call("devkit_work_get", { id: "WI-0001" })).data.thread.at(-1)).toMatchObject({ kind: "report", from: "agent:worker" });
  });

  it("ENG-TC-407 an agent reports its live status; list returns the feed", async () => {
    const { call } = await connect();
    expect((await call("devkit_agent", { id: "engine-worker", role: "builder", item: "WI-0001", doing: "CRC" })).data)
      .toMatchObject({ id: "engine-worker", role: "builder", item: "WI-0001", release: "R-0.1.0", state: "running" });
    expect((await call("devkit_agent", { id: "engine-worker", state: "waiting", doing: "on the owner" })).data.state).toBe("waiting");
    const feed = (await call("devkit_agent", { list: true })).data;
    expect(feed.agents.map((a: { id: string }) => a.id)).toEqual(["engine-worker"]);
    expect(feed.releases.map((r: { id: string }) => r.id)).toEqual(["R-0.1.0"]);
    expect((await call("devkit_agent", { id: "Bad Id" })).error).toBe(true);
  });

  it("ENG-TC-408 an agent reads what is new for it (and only once) and answers in its chat", async () => {
    const { root, call } = await connect();
    const { postChat } = await import("../../write/chat.ts");
    const { buildWorkspace } = await import("../../core/model.ts");
    postChat(buildWorkspace(root), "w1", { from: "human", text: "Please also check the CRC." });
    const first = (await call("devkit_chat", { agent: "w1" })).data;
    expect(first.messages.map((m: { text: string }) => m.text)).toEqual(["Please also check the CRC."]);
    expect(first.unread.agent).toBe(0);
    expect((await call("devkit_chat", { agent: "w1" })).data.messages).toEqual([]); // nothing new the second time
    expect((await call("devkit_chat", { agent: "w1", text: "Done, CRC-8 checked." })).data).toMatchObject({ id: 2, from: "agent" });
    expect((await call("devkit_chat", { list: true })).data[0]).toMatchObject({ agent: "w1", unread: { human: 1, agent: 0 } });
    expect((await call("devkit_chat", { agent: "w1", all: true })).data.messages).toHaveLength(2);
    expect((await call("devkit_chat", { agent: "Bad Id" })).error).toBe(true);
  });

  it("ENG-TC-410 an agent records an item's sources; filing an inbox note records it on the items", async () => {
    const { root, call } = await connect();
    const { postChat } = await import("../../write/chat.ts");
    const { addInbox } = await import("../../write/inbox.ts");
    const { buildWorkspace } = await import("../../core/model.ts");
    postChat(buildWorkspace(root), "director", { from: "human", text: "Make the driver retry." });
    const note = addInbox(buildWorkspace(root), { text: "And log the retries" });
    expect((await call("devkit_work_from", { id: "WI-0001", from: [{ chat: "director#1" }] })).data).toEqual({ id: "WI-0001", from: [{ chat: "director#1" }] });
    expect((await call("devkit_work_from", { id: "WI-0001", from: [{ chat: "director#2" }] })).error).toBe(true); // no such message
    expect((await call("devkit_work_from", { id: "WI-0001", from: [{ mail: "x" }] })).error).toBe(true);
    expect((await call("devkit_work_from", { id: "WI-0404", from: [{ chat: "director#1" }] })).error).toBe(true);
    await call("devkit_inbox_file", { id: note.id, items: ["WI-0001", "WI-0002"] });
    expect((await call("devkit_work_get", { id: "WI-0001" })).data.from).toEqual([{ chat: "director#1" }, { inbox: note.id }]);
    expect((await call("devkit_work_get", { id: "WI-0002" })).data.from).toEqual([{ inbox: note.id }]);
    expect((await call("devkit_work_from", { id: "WI-0001", from: [], replace: true })).data.from).toEqual([]);
    expect((await call("devkit_work_get", { id: "WI-0001" })).data.from).toBeUndefined();
  });

  it("ENG-TC-411 agents read the docs tree as an outline and arrange it through the same write", async () => {
    const { call } = await connect();
    const before = (await call("devkit_docs_tree")).data;
    expect(before.at(-1)).toEqual({ group: "unsorted", title: "Unsorted", tree: null, items: [{ doc: "plat/README.md", title: expect.any(String), module: "plat" }] });
    expect(JSON.stringify(before)).not.toContain("markdown");
    expect((await call("devkit_docs_tree", { op: "create", tree: "plat", title: "Guides" })).data).toEqual({ tree: "plat", file: "plat/docs.tree.yaml", group: "guides" });
    expect((await call("devkit_docs_tree", { op: "move", tree: "plat", doc: "plat/README.md", parent: "guides" })).error).toBe(false);
    const plat = (await call("devkit_docs_tree")).data.find((g: { tree: string }) => g.tree === "plat");
    expect(plat.items).toEqual([{ group: "guides", title: "Guides", tree: "plat", items: [{ doc: "plat/README.md", title: expect.any(String), module: "plat" }] }]);
    expect((await call("devkit_docs_tree", { op: "rename", tree: "plat", group: "nope", title: "x" })).error).toBe(true);
  });
});
