import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeGitRepo, read, tempCopy, write } from "../../../test/helpers.ts";
import { INBOX_LIMITS } from "../../write/inbox.ts";
import { serve, watchTree, type ServeOptions } from "../index.ts";

let server: http.Server | null = null;
afterEach(() => { server?.close(); server = null; });

async function start(viewerDir?: string) {
  const root = tempCopy();
  server = await serve({ root, port: 0, quiet: true, viewerDir });
  const port = (server.address() as { port: number }).port;
  const api = async (p: string, init?: RequestInit) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, init);
    return { status: r.status, cors: r.headers.get("access-control-allow-origin"), body: await r.json() as any };
  };
  const send = (method: string, p: string, body: unknown) =>
    api(p, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { root, port, api, send };
}

/** The hub's own origin, as a browser on it sends it. */
const ownOrigin = (port: number) => ({ Origin: `http://127.0.0.1:${port}` });
/** Set the passcode (first time) or log in, from the hub's own origin; returns the approver headers. */
async function approver(port: number, passcode = "test passcode 1"): Promise<Record<string, string>> {
  const st = JSON.parse((await raw(port, "GET", "/api/approver", ownOrigin(port))).text);
  const r = st.passcode
    ? await raw(port, "POST", "/api/approver/login", ownOrigin(port), JSON.stringify({ passcode }))
    : await raw(port, "POST", "/api/approver/setup", ownOrigin(port), JSON.stringify({ passcode, confirm: passcode }));
  if (r.status !== 200) throw new Error(`approver login: ${r.status} ${r.text}`);
  return { ...ownOrigin(port), Authorization: `Bearer ${JSON.parse(r.text).token}` };
}

describe("http api", () => {
  it("ENG-TC-301 serves model, module, diagnostics", async () => {
    const { api } = await start();
    const m = await api("/api/model");
    expect(m).toMatchObject({ status: 200, cors: null }); // no Origin: no CORS header needed (SPEC §4.3)
    expect(Object.keys(m.body.modules)).toContain("plat.drv");
    expect((await api("/api/modules/plat.drv")).body.id).toBe("plat.drv");
    expect((await api("/api/modules/nope")).status).toBe(404);
    expect(Array.isArray((await api("/api/diagnostics")).body)).toBe(true);
    expect((await api("/api/work/WI-0001")).body.thread).toHaveLength(2);
  });

  it("ENG-TC-301 approve, thread post and facet upsert write files; bad input is a 400", async () => {
    const { root, port, api, send } = await start();
    expect((await raw(port, "POST", "/api/approve", await approver(port), JSON.stringify({ module: "plat.drv" }))).status).toBe(200);
    expect((await api("/api/modules/plat.drv")).body.approved).toBe(true);
    expect((await api("/api/diff?module=plat.drv&path=src/drv.c")).body).toMatchObject({ change: "same", patch: "" });
    expect((await api("/api/diff?module=plat.hal&path=x")).status).toBe(400);
    // feedback goes into the module's own repo (SPEC §2.5, WAY-9), is never hashed, and is not a work item
    const hashBefore = (await api("/api/modules/plat.drv")).body.hash;
    const fb = await send("POST", "/api/feedback", { module: "plat.drv", facet: "runtime", block: "cmd", text: "Retry once on a bus error" });
    expect(fb.status).toBe(200);
    expect(fs.existsSync(path.join(root, "plat/drv/feedback.yaml"))).toBe(true);
    expect((await api("/api/model")).body.feedback).toMatchObject([{ module: "plat.drv", facet: "runtime", block: "cmd", status: "open", by: "human" }]);
    expect((await api("/api/modules/plat.drv")).body.hash).toBe(hashBefore);
    expect((await api("/api/model")).body.work.items.length).toBe(2);
    expect((await send("POST", "/api/feedback/resolve", { module: "plat.drv", id: fb.body.item.id, resolution: "Added a retry" })).body.item.status).toBe("resolved");
    expect((await send("POST", "/api/feedback", { module: "plat.drv", text: " " })).status).toBe(400);
    expect((await send("POST", "/api/feedback", { module: "plat.drv", facet: "runtime", block: "nope", text: "x" })).status).toBe(400);
    // canvas drafts sit beside the facet, are never hashed, and an empty draft deletes the file (SPEC §3.2)
    const draft = { nodes: [{ op: "add", id: "d-1", kind: "step", label: "Check CRC", text: "sketch" }], edges: [{ op: "add", id: "de-1", from: "cmd", to: "d-1" }] };
    expect((await send("PUT", "/api/drafts", { module: "plat.drv", facet: "runtime", draft })).status).toBe(200);
    expect(fs.existsSync(path.join(root, "plat/drv/facets/runtime.draft.yaml"))).toBe(true);
    const viewed = (await api("/api/modules/plat.drv")).body;
    expect(viewed.hash).toBe(hashBefore);
    expect(viewed.facets.find((x: { id: string }) => x.id === "runtime").draft.nodes[0].label).toBe("Check CRC");
    expect((await send("PUT", "/api/drafts", { module: "plat.drv", facet: "overview", draft })).status).toBe(400); // derived: no drafts
    expect((await send("PUT", "/api/drafts", { module: "plat.drv", facet: "runtime", draft: { nodes: [{ op: "bogus", id: "x" }] } })).status).toBe(400);
    expect((await send("DELETE", "/api/drafts?module=plat.drv&facet=runtime", undefined)).body.removed).toBe(true);
    expect(fs.existsSync(path.join(root, "plat/drv/facets/runtime.draft.yaml"))).toBe(false);
    expect((await send("POST", "/api/approve", { module: "plat.drv" })).status).toBe(403); // no hub origin, no passcode
    expect((await send("POST", "/api/work/WI-0001/thread", { from: "human", kind: "answer", text: "yes" })).body.entry.answers).toBe(1);
    const f = (await api("/api/modules/prod.app")).body.facets[0];
    const put = await send("PUT", "/api/modules/prod.app/facets/main", { ...f, title: "Main loop v2", layout: { boot: { x: 1, y: 2 } } });
    expect(put).toMatchObject({ status: 200, body: { written: ["prod/app/facets/main.facet.yaml", "prod/app/facets/main.layout.json"] } });
    expect(read(root, "prod/app/facets/main.facet.yaml")).toContain("Main loop v2");
    expect((await api("/api/modules/prod.app")).body.facets[0].layout).toEqual({ boot: { x: 1, y: 2 } });
    expect((await send("PUT", "/api/modules/prod.app/facets/main", { viewpoint: "x", title: "t", nodes: [{ id: "a" }] })).status).toBe(400);
    expect((await api("/api/nope")).status).toBe(404);
  });

  it("ENG-TC-302 emits `changed` over SSE when workspace files change (ignoring build/)", async () => {
    const { root, port } = await start();
    const events: string[] = [];
    const req = http.get(`http://127.0.0.1:${port}/api/events`, (res) => res.on("data", (d) => events.push(d.toString())));
    await new Promise((r) => setTimeout(r, 200));
    write(root, "plat/drv/build/x.o", "ignored");
    await new Promise((r) => setTimeout(r, 600));
    expect(events.join("")).not.toContain("event: changed");
    write(root, "plat/drv/src/drv.c", "changed");
    await new Promise((r) => setTimeout(r, 800));
    req.destroy();
    expect(events.join("")).toContain("event: changed");
  });

  it("ENG-TC-303 serves a static viewer with SPA fallback", async () => {
    const dist = tempCopy();
    fs.writeFileSync(path.join(dist, "index.html"), "<html>viewer</html>");
    const { port } = await start(dist);
    for (const p of ["/", "/modules/plat.drv"]) {
      const r = await fetch(`http://127.0.0.1:${port}${p}`);
      expect(await r.text()).toBe("<html>viewer</html>");
    }
  });

  it("ENG-TC-304 POST /api/inbox stores the hub note with its images; GET lists it; bad input is a 400", async () => {
    const { root, api, send } = await start();
    const img = { type: "image/png", data: Buffer.from("png-bytes").toString("base64") };
    const r = await send("POST", "/api/inbox", { text: "Make this one block", url: "#x", targets: [{ kind: "module", module: "plat.drv" }], images: [img, img] });
    expect(r.status).toBe(200);
    const id = r.body.entry.id as string;
    expect(fs.readdirSync(path.join(root, ".devkit/records/inbox")).sort()).toEqual([`${id}-1.png`, `${id}-2.png`, `${id}.yaml`]);
    expect((await api("/api/inbox")).body.map((e: { id: string }) => e.id)).toEqual([id]);
    expect((await send("POST", "/api/inbox", { text: "" })).status).toBe(400);
    expect((await send("POST", "/api/inbox", { text: "x", images: [{ type: "image/svg+xml", data: "PHN2Zz4=" }] })).status).toBe(400);
  });

  it("ENG-TC-305 POST /api/ask makes a planned item bound to the place; a bad place is a 400", async () => {
    const { api, send } = await start();
    const r = await send("POST", "/api/ask", { module: "plat.drv", facet: "runtime", block: "cmd", text: "Fill in the error cases" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ created: true, item: "WI-0003" });
    expect((await api("/api/work/WI-0003")).body).toMatchObject({ status: "planned", place: { block: "cmd" } });
    expect((await send("POST", "/api/ask", { module: "plat.drv", facet: "runtime", block: "nope", text: "x" })).status).toBe(400);
  });

  it("ENG-TC-326 an ask records the source it was made from; a bad or unknown source is a 400", async () => {
    const { root, api, send } = await start();
    const { postChat } = await import("../../write/chat.ts");
    const { buildWorkspace } = await import("../../core/model.ts");
    postChat(buildWorkspace(root), "director", { from: "human", text: "The read needs a timeout" });
    const r = await send("POST", "/api/ask", { module: "plat.drv", text: "Add a read timeout", from: [{ chat: "director#1" }] });
    expect(r.status).toBe(200);
    expect((await api(`/api/work/${r.body.item}`)).body.from).toEqual([{ chat: "director#1" }]);
    expect((await api("/api/model")).body.work.sources["chat:director#1"]).toEqual([{ id: r.body.item, status: "planned" }]);
    expect((await send("POST", "/api/ask", { module: "plat.drv", text: "x", from: [{ chat: "director#9" }] })).status).toBe(400);
    expect((await send("POST", "/api/ask", { module: "plat.drv", text: "x", from: [{ chat: 1 }] })).status).toBe(400);
    expect((await send("POST", "/api/ask", { module: "plat.drv", text: "x", from: "director#1" })).status).toBe(400);
  });

  it("ENG-TC-327 docs tree: one op per call, answered with the new tree; own origin only", async () => {
    const { root, port, send } = await start();
    const r = await send("POST", "/api/docs/tree", { op: "create", tree: "workspace", title: "Guides" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ tree: "workspace", file: "docs.tree.yaml", group: "guides" });
    expect(r.body.docs[0]).toMatchObject({ kind: "group", id: "guides", tree: "workspace", children: [] });
    const own = await raw(port, "POST", "/api/docs/tree", ownOrigin(port), JSON.stringify({ op: "move", tree: "workspace", doc: "plat/README.md", parent: "guides", index: null }));
    expect(own.status).toBe(200);
    expect(JSON.parse(own.text).docs[0].children).toMatchObject([{ kind: "doc", path: "plat/README.md" }]);
    expect((await raw(port, "POST", "/api/docs/tree", { Origin: "http://evil.example" }, JSON.stringify({ op: "create", tree: "workspace", title: "Evil" }))).status).toBe(403);
    expect((await send("POST", "/api/docs/tree", { op: "explode", tree: "workspace" })).status).toBe(400);
    expect((await send("POST", "/api/docs/tree", { op: "rename", tree: "workspace", group: "nope", title: "Y" })).status).toBe(400);
    expect((await send("POST", "/api/docs/tree", { op: "move", tree: "workspace", doc: "../x.md" })).status).toBe(400);
    expect((await send("POST", "/api/docs/nope", {})).status).toBe(404);
    expect(read(root, "docs.tree.yaml")).not.toContain("Evil");
  });
});

/** A raw HTTP request (fetch would drop or normalise some headers and paths). */
function raw(port: number, method: string, p: string, headers: Record<string, string> = {}, body?: string) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers: { ...headers, ...(body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {}) } }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}
async function startWith(o: Partial<ServeOptions>) {
  const root = tempCopy();
  server = await serve({ root, port: 0, quiet: true, ...o });
  return { root, port: (server.address() as { port: number }).port };
}

describe("http api: import and limits", () => {
  it("ENG-TC-310 POST /api/import clones a repo into the workspace; bad input is a 400", async () => {
    const url = makeGitRepo("ext");
    const { root, port } = await startWith({});
    expect((await raw(port, "POST", "/api/import", {}, JSON.stringify({ url: "https://u:p@x/y.git" }))).status).toBe(400);
    expect((await raw(port, "POST", "/api/import", {}, JSON.stringify({}))).status).toBe(400);
    const r = await raw(port, "POST", "/api/import", {}, JSON.stringify({ url })); // a local path: never over HTTP
    expect(r.status).toBe(400);
    expect(JSON.parse(r.text).error).toMatch(/file: URLs are refused/);
    expect(fs.existsSync(path.join(root, "repos/ext"))).toBe(false);
    expect((await raw(port, "POST", "/api/import", {}, JSON.stringify({ url: "u:p@github.com:a/b.git" }))).status).toBe(400);
    // a well-formed remote URL reaches git (no network here, so the clone fails cleanly and leaves nothing)
    const remote = await raw(port, "POST", "/api/import", {}, JSON.stringify({ url: "https://127.0.0.1:1/none.git", id: "none" }));
    expect(remote.status).toBe(400);
    expect(JSON.parse(remote.text).error).toMatch(/git clone failed/);
    expect(fs.existsSync(path.join(root, "repos/none"))).toBe(false);
  });

  it("ENG-TC-311 a body over the cap is a 413; the inbox caps unfiled notes", async () => {
    const { port } = await startWith({ maxBody: 1000, maxInboxBody: 2000 });
    const big = JSON.stringify({ module: "plat.drv", text: "x", pad: "y".repeat(5000) });
    const r = await raw(port, "POST", "/api/feedback", {}, big);
    expect(r.status).toBe(413);
    expect((await raw(port, "POST", "/api/inbox", {}, big)).status).toBe(413);
    expect((await raw(port, "GET", "/api/model")).status).toBe(200); // still up
    const was = INBOX_LIMITS.open;
    INBOX_LIMITS.open = 1;
    try {
      expect((await raw(port, "POST", "/api/inbox", {}, JSON.stringify({ text: "one" }))).status).toBe(200);
      const two = await raw(port, "POST", "/api/inbox", {}, JSON.stringify({ text: "two" }));
      expect(two.status).toBe(400);
      expect(two.text).toMatch(/unfiled/);
    } finally { INBOX_LIMITS.open = was; }
  });

  it("ENG-TC-312 only the hub's own origin (or an allowed one) may call it from a browser", async () => {
    const { port } = await startWith({ allowOrigins: ["http://localhost:5173"] });
    const note = JSON.stringify({ module: "plat.drv", text: "a note" });
    const evil = { Origin: "http://evil.example" };
    const g = await raw(port, "GET", "/api/model", evil);
    expect(g.status).toBe(200);
    expect(g.headers["access-control-allow-origin"]).toBeUndefined();
    expect((await raw(port, "POST", "/api/feedback", evil, note)).status).toBe(403);
    expect((await raw(port, "POST", "/api/approve", evil, JSON.stringify({ module: "plat.drv" }))).status).toBe(403);
    expect((await raw(port, "OPTIONS", "/api/feedback", evil)).status).toBe(403);
    const own = { Origin: `http://127.0.0.1:${port}` };
    const o = await raw(port, "POST", "/api/feedback", own, note);
    expect(o.status).toBe(200);
    expect(o.headers["access-control-allow-origin"]).toBe(own.Origin);
    const dev = await raw(port, "OPTIONS", "/api/feedback", { Origin: "http://localhost:5173" });
    expect(dev.status).toBe(204);
    expect(dev.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(dev.headers["access-control-allow-headers"]).toMatch(/Authorization/);
    expect((await raw(port, "POST", "/api/feedback", {}, note)).status).toBe(200); // no Origin: CLI, agents
  });

  it("ENG-TC-313 a bad URL encoding is a 400 and the server stays up; static files stay inside the viewer dir", async () => {
    const base = fs.mkdtempSync(path.join(path.dirname(tempCopy()), "devkit-static-"));
    write(base, "dist/index.html", "<html>hub</html>");
    write(base, "dist-check/x.txt", "secret");
    const { port } = await startWith({ viewerDir: path.join(base, "dist") });
    expect((await raw(port, "GET", "/api/modules/%E0%A4%A")).status).toBe(400);
    expect((await raw(port, "GET", "/%E0%A4%A")).status).toBe(400);
    expect((await raw(port, "GET", "/api/model")).status).toBe(200);
    const t = await raw(port, "GET", "/..%2fdist-check/x.txt");
    expect(t.status).toBe(403);
    expect(t.text).not.toContain("secret");
    expect((await raw(port, "GET", "/x/y")).text).toContain("hub"); // SPA fallback still works
  });
});

describe("http api: code and editor", () => {
  it("ENG-TC-314 GET /api/file serves an artifact, nothing else", async () => {
    const { port } = await startWith({});
    const model = JSON.parse((await raw(port, "GET", "/api/model")).text);
    const a = model.modules["plat.drv"].artifacts.find((x: { path: string }) => x.path.endsWith(".c"));
    const r = await raw(port, "GET", `/api/file?module=plat.drv&path=${encodeURIComponent(a.path)}`);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.text)).toMatchObject({ path: a.path, language: "c", sha256: a.sha256 });
    expect((await raw(port, "GET", "/api/file?module=plat.drv&path=..%2F..%2Fdevkit.workspace.yaml")).status).toBe(404);
    expect((await raw(port, "GET", "/api/file?module=nope&path=x")).status).toBe(404);
    expect((await raw(port, "GET", "/api/file")).status).toBe(404);
  });

  it("ENG-TC-315 GET /api/editor says where the editor is", async () => {
    let s = await startWith({});
    expect(JSON.parse((await raw(s.port, "GET", "/api/editor")).text)).toEqual({ configured: false });
    server!.close();
    const tok = path.join(fs.mkdtempSync(path.join(path.dirname(s.root), "devkit-tok-")), "editor-token");
    fs.writeFileSync(tok, "abc123\n");
    s = await startWith({ editorUrl: "http://10.0.0.5:4478/", editorTokenFile: tok });
    expect(JSON.parse((await raw(s.port, "GET", "/api/editor", await approver(s.port))).text)).toEqual({ configured: true, session: true, url: "http://10.0.0.5:4478", root: s.root, token: "abc123" });
    const evil = await raw(s.port, "GET", "/api/editor", { Origin: "http://evil.example" });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined(); // a foreign page cannot read the token
  });

  it("ENG-TC-329 the editor link and token only to a passcode session", async () => {
    const tok = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "devkit-tok-")), "editor-token");
    fs.writeFileSync(tok, "fake-editor-token\n");
    const { port } = await startWith({ editorUrl: "http://10.0.0.5:4478/", editorTokenFile: tok });
    for (const h of [{}, ownOrigin(port), { ...ownOrigin(port), Authorization: "Bearer forged" }]) {
      const r = await raw(port, "GET", "/api/editor", h);
      expect(JSON.parse(r.text)).toEqual({ configured: true, session: false });
      expect(r.text).not.toContain("fake-editor-token");
      expect(r.text).not.toContain("10.0.0.5");
    }
    const auth = await approver(port);
    expect(JSON.parse((await raw(port, "GET", "/api/editor", auth)).text)).toMatchObject({ session: true, url: "http://10.0.0.5:4478", token: "fake-editor-token" });
    expect((await raw(port, "GET", "/api/model")).text).not.toContain("fake-editor-token");
  });
});

describe("http api: agents", () => {
  it("ENG-TC-316 GET/POST /api/agents and the SSE agents event", async () => {
    const { port } = await startWith({});
    expect(JSON.parse((await raw(port, "GET", "/api/agents")).text)).toMatchObject({ agents: [], releases: [] });
    // listen for the agents event
    const got = new Promise<string>((resolve, reject) => {
      const req = http.get({ host: "127.0.0.1", port, path: "/api/events" }, (res) => {
        let buf = "";
        res.on("data", (d) => { buf += d; const m = /event: agents\ndata: (.*)\n/.exec(buf); if (m) { req.destroy(); resolve(m[1]); } });
      });
      req.on("error", (e) => { if (!/socket hang up|aborted/.test(String(e))) reject(e); });
    });
    await new Promise((r) => setTimeout(r, 150));
    const p = await raw(port, "POST", "/api/agents", {}, JSON.stringify({ id: "w1", role: "builder", item: "WI-0001", doing: "CRC" }));
    expect(p.status).toBe(200);
    expect(JSON.parse(p.text).agent).toMatchObject({ id: "w1", release: "R-0.1.0", state: "running" });
    const feed = JSON.parse(await got);
    expect(feed.agents[0]).toMatchObject({ id: "w1", stale: false });
    expect(feed.releases[0].id).toBe("R-0.1.0");
    expect((await raw(port, "POST", "/api/agents", {}, JSON.stringify({ id: "Bad Id" }))).status).toBe(400);
    expect((await raw(port, "POST", "/api/agents", { Origin: "http://evil.example" }, JSON.stringify({ id: "w2" }))).status).toBe(403);
    expect(JSON.parse((await raw(port, "GET", "/api/agents")).text).agents.map((a: { id: string }) => a.id)).toEqual(["w1"]);
  });

  it("ENG-TC-306 PUT /api/drafts with sketch marks files one work item for the facet", async () => {
    const { send } = await start();
    const draft = { marks: [{ op: "add", id: "m-1", type: "note", x: 0, y: 0, text: "Add a retry" }] };
    const a = await send("PUT", "/api/drafts", { module: "plat.drv", facet: "overview", draft });
    expect(a.status).toBe(200);
    expect(a.body.item).toMatch(/^WI-\d{4}$/);
    const b = await send("PUT", "/api/drafts", { module: "plat.drv", facet: "overview", draft });
    expect(b.body.item).toBe(a.body.item);
  });
});

describe("http api: hosts and bodies (WI-0034)", () => {
  it("ENG-TC-317 only known hosts are answered (DNS rebinding); every body is checked before the write", async () => {
    const { root, port } = await startWith({ allowHosts: ["hub.example"] });
    const evil = await raw(port, "GET", "/api/model", { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` });
    expect(evil.status).toBe(403);
    expect(evil.text).toMatch(/not one this hub answers to/);
    expect((await raw(port, "GET", "/api/model", { Host: `hub.example:${port}` })).status).toBe(200);
    expect((await raw(port, "GET", "/api/model", { Host: `localhost:${port}` })).status).toBe(200);
    // bodies: a wrong or missing field is a 400 naming it, before anything is written
    const fb = await raw(port, "POST", "/api/feedback", {}, JSON.stringify({ module: "plat.drv", text: "x".repeat(20_001) }));
    expect(fb.status).toBe(400);
    expect(JSON.parse(fb.text).error).toMatch(/^bad request: text/);
    expect(fs.existsSync(path.join(root, "plat/drv/feedback.yaml"))).toBe(false);
    expect(JSON.parse((await raw(port, "POST", "/api/approve", await approver(port), JSON.stringify({ scope: "module" }))).text).error).toMatch(/bad request: module/);
    expect((await raw(port, "POST", "/api/work/WI-0001/thread", {}, JSON.stringify({ from: "human", kind: "note", text: 5 }))).status).toBe(400);
    expect((await raw(port, "GET", "/api/inbox?status=bogus")).status).toBe(400);
    expect((await raw(port, "DELETE", "/api/drafts?module=plat.drv")).status).toBe(400);
    expect((await raw(port, "POST", "/api/agents", {}, JSON.stringify({ id: "w", state: "sleeping" }))).status).toBe(400);
    // null means "not given" for optional fields
    const ok = await raw(port, "POST", "/api/feedback", {}, JSON.stringify({ module: "plat.drv", facet: null, block: null, text: "fine" }));
    expect(ok.status).toBe(200);
  });
});

describe("http api: chat (WI-0018)", () => {
  it("ENG-TC-318 the hub posts as the owner, reads a thread, marks it read; SSE sends a chat event", async () => {
    const { port } = await startWith({});
    expect(JSON.parse((await raw(port, "GET", "/api/chat")).text).threads).toEqual([]);
    const got = new Promise<string>((resolve, reject) => {
      const req = http.get({ host: "127.0.0.1", port, path: "/api/events" }, (res) => {
        let buf = "";
        res.on("data", (d) => { buf += d; const m = /event: chat\ndata: (.*)\n/.exec(buf); if (m) { req.destroy(); resolve(m[1]); } });
      });
      req.on("error", (e) => { if (!/socket hang up|aborted/.test(String(e))) reject(e); });
    });
    await new Promise((r) => setTimeout(r, 150));
    const p = await raw(port, "POST", "/api/chat/director", {}, JSON.stringify({ text: "How far is WI-0001?", item: "WI-0001", from: "agent" }));
    expect(p.status).toBe(200);
    expect(JSON.parse(p.text).message).toMatchObject({ id: 1, from: "human", item: "WI-0001" }); // `from` in the body is ignored
    const ev = JSON.parse(await got);
    expect(ev).toMatchObject({ agent: "director", threads: [{ agent: "director", unread: { agent: 1 } }] });
    const t = JSON.parse((await raw(port, "GET", "/api/chat/director?since=0")).text);
    expect(t.messages).toHaveLength(1);
    expect(JSON.parse((await raw(port, "POST", "/api/chat/director/read", {}, "{}")).text).read.human).toBe(1);
    expect((await raw(port, "POST", "/api/chat/director", {}, JSON.stringify({ text: "" }))).status).toBe(400);
    expect((await raw(port, "POST", "/api/chat/Bad%20Id", {}, JSON.stringify({ text: "x" }))).status).toBe(400);
    expect((await raw(port, "GET", "/api/chat/director?since=-1")).status).toBe(400);
    expect((await raw(port, "POST", "/api/chat/director", { Origin: "http://evil.example" }, JSON.stringify({ text: "x" }))).status).toBe(403);
  });
});

describe("http api: chat attachments (WI-0048)", () => {
  it("ENG-TC-319 posts files with a message; serves only named ones, images inline, others as downloads", async () => {
    const { port } = await startWith({});
    const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
    const p = await raw(port, "POST", "/api/chat/director", {}, JSON.stringify({ attachments: [
      { type: "image/png", data: png, name: "a.png" }, { type: "text/html", data: Buffer.from("<b>x</b>").toString("base64"), name: "page.html" }] }));
    expect(p.status).toBe(200);
    expect(JSON.parse(p.text).message.attachments.map((a: { file: string }) => a.file)).toEqual(["1-1.png", "1-2.html"]);
    const get = (f: string) => fetch(`http://127.0.0.1:${port}/api/chat/director/files/${f}`);
    const img = await get("1-1.png");
    expect([img.status, img.headers.get("content-type"), img.headers.get("x-content-type-options")]).toEqual([200, "image/png", "nosniff"]);
    expect(Buffer.from(await img.arrayBuffer()).toString("base64")).toBe(png);
    const doc = await get("1-2.html");
    expect(doc.headers.get("content-type")).toBe("application/octet-stream");
    expect(doc.headers.get("content-disposition")).toMatch(/^attachment; filename\*=UTF-8''page\.html$/);
    expect(doc.headers.get("content-security-policy")).toMatch(/sandbox/);
    expect((await get("2-1.png")).status).toBe(404);
    expect((await get("..%2Fdirector.yaml")).status).toBe(404);
    expect((await raw(port, "POST", "/api/chat/director", {}, JSON.stringify({ attachments: [{ data: 5 }] }))).status).toBe(400);
  });
});

describe("http api: attention (WI-0045)", () => {
  it("ENG-TC-320 GET /api/attention returns the ranked queue grouped by topic", async () => {
    const { port } = await startWith({});
    const r = await raw(port, "GET", "/api/attention");
    expect(r.status).toBe(200);
    const q = JSON.parse(r.text);
    expect(q).toMatchObject({ formula: expect.stringMatching(/^rank = impact × urgency/), total: expect.any(Number) });
    expect(q.groups.flatMap((g: { entries: { kind: string; source: { id: string } }[] }) => g.entries)
      .find((e: { kind: string }) => e.kind === "question")).toMatchObject({ source: { id: "WI-0001" }, link: "/api/work/WI-0001" });
  });
});

describe("http api: review backlog (WI-0046)", () => {
  it("ENG-TC-321 GET /api/backlog lists unseen work; POST /api/seen marks it", async () => {
    const { port } = await startWith({});
    const b = JSON.parse((await raw(port, "GET", "/api/backlog")).text);
    expect(b).toMatchObject({ owner: "human", total: expect.any(Number) });
    expect(b.entries.length).toBe(b.total);
    const s = await raw(port, "POST", "/api/seen", {}, JSON.stringify({ all: true }));
    expect(JSON.parse(s.text)).toEqual({ owner: "human", marked: b.total });
    expect(JSON.parse((await raw(port, "GET", "/api/backlog?owner=human")).text).total).toBe(0);
    expect((await raw(port, "POST", "/api/seen", {}, JSON.stringify({ items: ["WI-9"] }))).status).toBe(400);
    expect((await raw(port, "GET", "/api/backlog?owner=..%2Fx")).status).toBe(400);
  });
});

describe("http api: usage (WI-0047, WI-0055)", () => {
  it("ENG-TC-322 GET /api/usage reports the logs' usage; bad filters are a 400", async () => {
    const { root, port } = await startWith({});
    const logs = path.join(root, "work", "test-logs"); // DEVKIT_CLAUDE_LOGS is read on each request
    write(logs, "p/s.jsonl", JSON.stringify({ sessionId: "s", timestamp: "2026-12-16T10:00:00Z", message: { id: "m1", model: "x", usage: { input_tokens: 7 } } }));
    const old = process.env.DEVKIT_CLAUDE_LOGS;
    process.env.DEVKIT_CLAUDE_LOGS = logs;
    try {
      const u = JSON.parse((await raw(port, "GET", "/api/usage?from=2026-12-16")).text);
      expect(u).toMatchObject({ logs: { found: true, files: 1 }, total: { messages: 1, tokens: { input: 7 }, unpriced: 1 }, unpricedModels: ["x"] });
      expect((await raw(port, "GET", "/api/usage?item=WI-9")).status).toBe(400);
      expect((await raw(port, "GET", "/api/usage?release=R-9")).status).toBe(400);
      expect((await raw(port, "GET", "/api/usage?to=later")).status).toBe(400);
    } finally { if (old === undefined) delete process.env.DEVKIT_CLAUDE_LOGS; else process.env.DEVKIT_CLAUDE_LOGS = old; }
  });
});

describe("http api: only the owner approves (WI-0035)", () => {
  it("ENG-TC-323 approve and revoke need a passcode session from the hub's own origin; by is set by the server", async () => {
    const { root, port } = await startWith({});
    const own = ownOrigin(port);
    const body = JSON.stringify({ module: "plat.drv", by: "agent:sneaky" });
    expect(JSON.parse((await raw(port, "GET", "/api/approver", own)).text)).toEqual({ passcode: false, session: false });
    // no passcode yet: login is refused, approve is refused
    expect((await raw(port, "POST", "/api/approver/login", own, JSON.stringify({ passcode: "whatever long" }))).status).toBe(409);
    expect((await raw(port, "POST", "/api/approve", own, body)).status).toBe(401);
    // setup: own origin only, at least 8 characters, typed twice
    expect((await raw(port, "POST", "/api/approver/setup", {}, JSON.stringify({ passcode: "owner pass 1", confirm: "owner pass 1" }))).status).toBe(403);
    expect((await raw(port, "POST", "/api/approver/setup", { Origin: "http://evil.example" }, JSON.stringify({ passcode: "owner pass 1", confirm: "owner pass 1" }))).status).toBe(403);
    expect((await raw(port, "POST", "/api/approver/setup", own, JSON.stringify({ passcode: "short", confirm: "short" }))).status).toBe(400);
    expect((await raw(port, "POST", "/api/approver/setup", own, JSON.stringify({ passcode: "owner pass 1", confirm: "owner pass 2" }))).status).toBe(400);
    const setup = await raw(port, "POST", "/api/approver/setup", own, JSON.stringify({ passcode: "owner pass 1", confirm: "owner pass 1" }));
    expect(setup.status).toBe(200);
    expect(setup.text).not.toContain("owner pass 1");
    expect((await raw(port, "POST", "/api/approver/setup", own, JSON.stringify({ passcode: "taken over!", confirm: "taken over!" }))).status).toBe(409);
    const hashFile = fs.readFileSync(path.join(root, ".devkit/approver.json"), "utf8");
    expect(hashFile).not.toContain("owner pass 1");
    // a session token from login; without it (or without the own origin) nothing is approved
    const login = await raw(port, "POST", "/api/approver/login", own, JSON.stringify({ passcode: "owner pass 1" }));
    expect(login.status).toBe(200);
    const { token, expires } = JSON.parse(login.text);
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(Date.parse(expires) - Date.now()).toBeGreaterThan(29 * 60_000);
    expect(login.text).not.toContain(JSON.parse(hashFile).hash);
    const auth = { ...own, Authorization: `Bearer ${token}` };
    expect((await raw(port, "POST", "/api/approve", { Authorization: `Bearer ${token}` }, body)).status).toBe(403); // a token alone (curl, an agent) is not the hub
    expect((await raw(port, "POST", "/api/approve", { ...own, Authorization: "Bearer forged" }, body)).status).toBe(401);
    expect(JSON.parse((await raw(port, "GET", "/api/approver", auth)).text)).toEqual({ passcode: true, session: true });
    const ok = await raw(port, "POST", "/api/approve", auth, body);
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.text).approvals[0].by).toBe("human:owner"); // never the body's `by`
    expect(JSON.parse(fs.readFileSync(path.join(root, ".devkit/reviews.json"), "utf8")).modules["plat.drv"][0].by).toBe("human:owner");
    // rate limit: the fifth wrong passcode in a minute, then even the right one waits
    for (let i = 0; i < 4; i++) expect((await raw(port, "POST", "/api/approver/login", own, JSON.stringify({ passcode: `wrong pass ${i}` }))).status).toBe(401);
    expect((await raw(port, "POST", "/api/approver/login", own, JSON.stringify({ passcode: "wrong pass 5" }))).status).toBe(429);
    const locked = await raw(port, "POST", "/api/approver/login", own, JSON.stringify({ passcode: "owner pass 1" }));
    expect(locked.status).toBe(429);
    expect(locked.headers["retry-after"]).toMatch(/^\d+$/);
    // a token survives the lockout of other logins
    expect((await raw(port, "POST", "/api/revoke", auth, JSON.stringify({ module: "plat.drv" }))).status).toBe(200);
  });

  it("ENG-TC-324 revoke removes a module, all-block or block approval and tells open viewers", async () => {
    const { port } = await startWith({});
    const auth = await approver(port);
    const post = (p: string, b: unknown) => raw(port, "POST", p, auth, JSON.stringify(b));
    expect((await post("/api/approve", { module: "plat.drv", scope: "all-nodes" })).status).toBe(200);
    expect((await post("/api/approve", { module: "plat.drv" })).status).toBe(200);
    const events: string[] = [];
    const sse = http.get({ host: "127.0.0.1", port, path: "/api/events" }, (res) => res.on("data", (d) => events.push(String(d))));
    await new Promise((r) => setTimeout(r, 100));
    const one = await post("/api/revoke", { module: "plat.drv", scope: "facet:runtime#cmd" });
    expect(one.status).toBe(200);
    expect(JSON.parse(one.text).revoked.map((a: { scope: string }) => a.scope)).toEqual(["facet:runtime#cmd"]);
    await new Promise((r) => setTimeout(r, 500));
    sse.destroy();
    expect(events.join("")).toMatch(/event: changed/);
    const m = JSON.parse((await raw(port, "GET", "/api/modules/plat.drv")).text);
    expect(m.facets.find((f: { id: string }) => f.id === "runtime").nodes.find((n: { id: string }) => n.id === "cmd").review).toBe("new");
    expect(m.approved).toBe(true);
    expect((await post("/api/revoke", { module: "plat.drv", scope: "facet:runtime#cmd" })).status).toBe(400); // nothing to revoke
    expect((await post("/api/revoke", { module: "plat.drv" })).status).toBe(200);
    expect(JSON.parse((await raw(port, "GET", "/api/modules/plat.drv")).text).approved).toBe(false);
    expect((await post("/api/revoke", { module: "nope" })).status).toBe(400);
    expect((await raw(port, "POST", "/api/revoke", {}, JSON.stringify({ module: "plat.drv", scope: "all-nodes" }))).status).toBe(403);
  });
});

describe("watcher", () => {
  it("ENG-TC-325 watches the records dir inside .devkit/ and nothing else there", async () => {
    const root = tempCopy();
    write(root, ".devkit/records/agents/.keep", "");
    const seen: string[] = [];
    const w = watchTree(root, (f) => seen.push(f));
    try {
      await new Promise((r) => setTimeout(r, 50));
      write(root, ".devkit/write.lock", "{}");
      write(root, ".devkit/reviews.json", "{}");
      write(root, ".devkit/records/agents/w1.yaml", "id: w1\n");
      await new Promise((r) => setTimeout(r, 300));
    } finally { w.close(); }
    expect(seen).toContain(path.join(".devkit", "records", "agents", "w1.yaml"));
    expect(seen.filter((f) => !f.startsWith(path.join(".devkit", "records")))).toEqual([]);
  });
});

describe("http api: run checks and the API key (WI-0076, WI-0079)", () => {
  it("ENG-TC-328 POST /api/checks/request queues a request from the hub only; GET /api/checks shows it", async () => {
    const { root, port } = await startWith({});
    const own = ownOrigin(port);
    expect(JSON.parse((await raw(port, "GET", "/api/checks")).text)).toMatchObject({ pending: [], last: null });
    expect((await raw(port, "POST", "/api/checks/request", {}, "{}")).status).toBe(403); // curl, an agent
    expect((await raw(port, "POST", "/api/checks/request", { Origin: "http://evil.example" }, "{}")).status).toBe(403);
    expect((await raw(port, "POST", "/api/checks/request", own, JSON.stringify({ module: "nope" }))).status).toBe(400);
    expect((await raw(port, "POST", "/api/checks/nope", own, "{}")).status).toBe(404);
    const r = await raw(port, "POST", "/api/checks/request", own, JSON.stringify({ module: "plat.drv", facet: null }));
    expect(r.status).toBe(200);
    const { request, queued } = JSON.parse(r.text);
    expect(queued).toBe(true);
    expect(request).toMatchObject({ by: "human", status: "pending", module: "plat.drv" });
    expect(fs.existsSync(path.join(root, ".devkit/records/checks", `${request.id}.yaml`))).toBe(true);
    expect(JSON.parse((await raw(port, "POST", "/api/checks/request", own, "{}")).text)).toMatchObject({ queued: false, request: { id: request.id } });
    expect(JSON.parse((await raw(port, "GET", "/api/checks")).text).pending.map((x: { id: string }) => x.id)).toEqual([request.id]);
  });

  it("ENG-TC-330 the API key: set, replace, remove with the passcode from the hub; reads show only last 4", async () => {
    const FAKE = "sk-ant-fake-key-for-tests-0000wxyz"; // a fake, never a real key
    const { root, port } = await startWith({});
    const own = ownOrigin(port);
    const key = JSON.stringify({ key: FAKE });
    expect(JSON.parse((await raw(port, "GET", "/api/secrets")).text)).toEqual({ anthropicKey: false });
    expect((await raw(port, "POST", "/api/secrets/anthropic-key", {}, key)).status).toBe(403);
    expect((await raw(port, "POST", "/api/secrets/anthropic-key", { Origin: "http://evil.example" }, key)).status).toBe(403);
    expect((await raw(port, "POST", "/api/secrets/anthropic-key", own, key)).status).toBe(401);
    expect((await raw(port, "DELETE", "/api/secrets/anthropic-key", own)).status).toBe(401);
    const auth = await approver(port);
    const bad = await raw(port, "POST", "/api/secrets/anthropic-key", auth, JSON.stringify({ key: "sk-ant-oops not a key" }));
    expect(bad.status).toBe(400);
    expect(bad.text).not.toContain("oops");
    const set = await raw(port, "POST", "/api/secrets/anthropic-key", auth, key);
    expect(set.status).toBe(200);
    expect(JSON.parse(set.text)).toEqual({ anthropicKey: true, last4: "wxyz" });
    expect(fs.statSync(path.join(root, ".devkit/secrets.json")).mode & 0o777).toBe(0o600);
    for (const p of ["/api/secrets", "/api/model", "/api/agents", "/api/attention", "/api/checks", "/api/editor", "/api/approver"]) {
      const r = await raw(port, "GET", p, auth);
      expect(r.text, p).not.toContain(FAKE);
    }
    expect(JSON.parse((await raw(port, "GET", "/api/secrets")).text)).toEqual({ anthropicKey: true, last4: "wxyz" });
    expect(JSON.parse((await raw(port, "POST", "/api/secrets/anthropic-key", auth, JSON.stringify({ key: FAKE.replace("wxyz", "abcd") }))).text).last4).toBe("abcd");
    const del = await raw(port, "DELETE", "/api/secrets/anthropic-key", auth);
    expect(JSON.parse(del.text)).toEqual({ removed: true, anthropicKey: false });
    expect(fs.existsSync(path.join(root, ".devkit/secrets.json"))).toBe(false);
    expect((await raw(port, "POST", "/api/secrets/nope", auth, key)).status).toBe(404);
  });
});
