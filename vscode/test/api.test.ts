import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HubError, hubBase, hubClient, sseParser, type HubEvent } from "../src/api.ts";
import { type Fake, fakeEngine } from "./fake-engine.ts";

let fake: Fake;
beforeAll(async () => { fake = await fakeEngine(); });
afterAll(() => fake.close());

describe("API client", () => {
  it("VSC-TC-001 reads the model, attention, agents and a chat thread", async () => {
    const c = hubClient(fake.url + "/");
    expect(c.base).toBe(fake.url);
    expect(Object.keys((await c.model()).modules)).toContain("plat.drv");
    expect((await c.attention()).total).toBe(3);
    expect((await c.agents()).agents[0].id).toBe("director");
    expect((await c.chat("director")).messages[0].text).toBe("hi");
  });

  it("VSC-TC-001 posts asks, notes and chat messages in the engine's shapes", async () => {
    const c = hubClient(fake.url);
    fake.writes.length = 0;
    expect(await c.ask({ module: "plat.drv", facet: "runtime", block: "cmd" }, "Split this (at plat/drv/src/drv.c:3)")).toMatchObject({ item: "WI-0099", created: true });
    await c.note("Looks off", [{ kind: "module", module: "plat.drv", label: "plat/drv/src/drv.c:3" }], "#plat-drv");
    await c.say("director", "How far?");
    await c.markRead("director");
    expect(fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual(["POST /api/ask", "POST /api/inbox", "POST /api/chat/director", "POST /api/chat/director/read"]);
    expect(fake.writes[0].body).toEqual({ module: "plat.drv", facet: "runtime", block: "cmd", text: "Split this (at plat/drv/src/drv.c:3)" });
    expect(fake.writes[1].body).toEqual({ text: "Looks off", targets: [{ kind: "module", module: "plat.drv", label: "plat/drv/src/drv.c:3" }], url: "#plat-drv" });
    expect(fake.writes[2].body).toEqual({ text: "How far?" });
  });

  it("VSC-TC-001 turns engine errors and a dead hub into HubError with the reason", async () => {
    const c = hubClient(fake.url);
    await expect(c.ask({ module: "nope" }, "x")).rejects.toMatchObject({ status: 400, message: "bad request: module: unknown module 'nope'" });
    await expect(c.chat("ghost")).rejects.toBeInstanceOf(HubError);
    await expect(hubClient("http://127.0.0.1:1").model()).rejects.toMatchObject({ status: 0 });
  });

  it("VSC-TC-001 accepts only an http(s) hub URL", () => {
    expect(hubBase(" https://hub.example:4477/x/ ")).toBe("https://hub.example:4477/x");
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "not a url", ""]) expect(() => hubBase(bad)).toThrow(HubError);
  });
});

describe("live events", () => {
  it("VSC-TC-002 parses SSE split across chunks, CRLF, comments and multi-line data", () => {
    const feed = sseParser();
    expect(feed(": hi\n\nevent: chang")).toEqual([]);
    expect(feed("ed\r\ndata: {\"a\":1}\r\n\r\ndata: one\ndata: two\n\n")).toEqual([{ event: "changed", data: '{"a":1}' }, { event: "message", data: "one\ntwo" }]);
  });

  it("VSC-TC-002 streams the engine's events over fetch until aborted", async () => {
    const got: HubEvent[] = [];
    const ac = new AbortController();
    const done = hubClient(fake.url).events((e) => { got.push(e); if (got.length === 2) ac.abort(); }, ac.signal).catch((e) => e);
    await new Promise((r) => setTimeout(r, 100));
    fake.push("changed", { file: "x" });
    fake.push("agents", { agents: [] });
    await done;
    expect(got.map((e) => e.event)).toEqual(["changed", "agents"]);
  });
});

describe("approvals", () => {
  it("VSC-TC-006 the extension never calls an approval route (WAY-23)", () => {
    const src = path.join(import.meta.dirname, "../src");
    for (const f of fs.readdirSync(src)) {
      const text = fs.readFileSync(path.join(src, f), "utf8");
      expect(text, f).not.toMatch(/\/api\/(approve|revoke|approver)\b/);
      expect(text, f).not.toMatch(/Authorization|Bearer/i);
    }
    expect(Object.keys(hubClient(fake.url)).filter((k) => /approv|revoke/i.test(k))).toEqual([]);
  });
});
