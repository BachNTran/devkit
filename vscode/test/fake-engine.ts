// A fake engine for the tests (like viewer/tools/shoot.py's): the engine's own export of its mini test
// workspace on GET /api/model, small canned feeds elsewhere, and every write recorded for the test to inspect.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Model } from "../../contract/index.ts";

export const MODEL: Model = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../engine/test/fixtures/mini.model.json"), "utf8"));

export interface Fake { url: string; writes: { method: string; path: string; body: unknown }[]; push: (event: string, data: unknown) => void; close: () => Promise<void> }

export async function fakeEngine(): Promise<Fake> {
  const writes: Fake["writes"] = [];
  const streams = new Set<http.ServerResponse>();
  const send = (res: http.ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : undefined;
    if (req.method !== "GET") writes.push({ method: req.method!, path: url.pathname, body });
    const route = `${req.method} ${url.pathname}`;
    switch (route) {
      case "GET /api/model": return send(res, 200, MODEL);
      case "GET /api/attention": return send(res, 200, { at: "t", formula: "", total: 3, groups: [{ topic: "general", rank: 5, count: 3, entries: [] }] });
      case "GET /api/agents": return send(res, 200, { at: "t", agents: [{ id: "director", state: "running", updated: "t", online: true }], releases: [] });
      case "GET /api/chat/director": return send(res, 200, { devkit: 1, agent: "director", messages: [{ id: 1, at: "2026-12-25T10:00:00Z", from: "agent", text: "hi" }], read: {}, unread: { human: 1, agent: 0 } });
      case "POST /api/chat/director": return send(res, 200, { message: { id: 2, at: "t", from: "human", text: body.text } });
      case "POST /api/chat/director/read": return send(res, 200, { read: {}, unread: { human: 0, agent: 0 } });
      case "POST /api/ask":
        if (!MODEL.modules[body.module]) return send(res, 400, { error: `bad request: module: unknown module '${body.module}'` });
        return send(res, 200, { item: "WI-0099", created: true, entry: {} });
      case "POST /api/inbox": return send(res, 200, { entry: { id: "IN-20261225-abcd" } });
      case "GET /api/events":
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(": hello\n\n");
        streams.add(res);
        req.on("close", () => streams.delete(res));
        return;
      default: return send(res, 404, { error: `no route ${route}` });
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    writes,
    push: (event, data) => { for (const s of streams) s.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); },
    close: () => { for (const s of streams) s.end(); server.closeAllConnections(); return new Promise((r) => server.close(() => r())); },
  };
}
