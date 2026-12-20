import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { codes, diagnosticsAfter, edit, ENGINE_DIR, MINI, read, tempCopy, write } from "../../../test/helpers.ts";
import { canonicalJson, closureHash, expandArtifacts, moduleHash, nodeHash, scopeHash, sha256Hex } from "../hash.ts";
import { loadWorkspace } from "../loader.ts";
import { section } from "../docs.ts";
import { buildModel, buildWorkspace } from "../model.ts";
import { BUNDLED_SCHEMA_DIR, SCHEMA_NAMES, SchemaValidator } from "../schema.ts";
import { envStatus, moduleStatus, testResult } from "../traveler.ts";
import type { Model, TravelerFile } from "../types.ts";
import { bumpVersion, compareVersions, parseVersion } from "../versions.ts";
import { ArtifactError, languageOf, readArtifact, splitSourceRef } from "../artifact.ts";
import { staleReasons, verifyKey } from "../identity.ts";
import { buildReport, renderReport } from "../report.ts";
import { toolSummary } from "../derive.ts";
import { docDepth, wantedDepth } from "../settings.ts";

const NOW = new Date("2026-12-18T00:00:00Z");
const facet = (m: Model, mod: string, id: string) => m.modules[mod].facets.find((f) => f.id === id)!;
const setTraveler = (root: string, dir: string, t: Omit<TravelerFile, "devkit">) =>
  write(root, `${dir}/traveler.json`, JSON.stringify({ devkit: 1, ...t }));

describe("loader", () => {
  it("ENG-TC-001 discovers repos and nested modules with parents and children", () => {
    const m = buildModel(MINI);
    expect(Object.keys(m.modules)).toEqual(["plat", "plat.drv", "plat.hal", "plat.port", "prod", "prod.app", "workspace"]);
    expect(m.modules.workspace.children).toEqual(["plat", "prod"]);
    expect(m.modules.plat.children).toEqual(["plat.drv", "plat.hal", "plat.port"]);
    expect(m.modules["plat.drv"]).toMatchObject({ parent: "plat", repo: "plat", path: "plat/drv" });
    expect(m.modules.workspace).toMatchObject({ parent: null, repo: null, path: "", layer: "workspace" });
  });

  it("ENG-TC-001 treats a nested workspace (e.g. a test fixture) as opaque", () => {
    const root = tempCopy();
    fs.cpSync(MINI, path.join(root, "plat/drv/test/fixture"), { recursive: true });
    const m = buildModel(root);
    expect(Object.keys(m.modules)).toHaveLength(7);
    expect(m.diagnostics.filter((d) => d.code === "duplicate-module-id")).toEqual([]);
  });
});

describe("hashing", () => {
  it("ENG-TC-002 is deterministic and follows the SPEC formula", () => {
    const a = buildModel(MINI, { now: NOW });
    const b = buildModel(MINI, { now: NOW });
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
    const drv = a.modules["plat.drv"];
    const lines = drv.artifacts.map((f) => `${f.path}\t${f.sha256}\n`).join("");
    expect(drv.hash).toBe("sha256:" + sha256Hex(lines));
    expect(drv.artifacts.find((f) => f.path === "module.yaml")?.role).toBe("manifest");
    const src = drv.artifacts.find((f) => f.path === "src/drv.c")!;
    expect(src.sha256).toBe(sha256Hex(read(MINI, "plat/drv/src/drv.c")));
    expect([...drv.artifacts.map((x) => x.path)]).toEqual([...drv.artifacts.map((x) => x.path)].sort());
  });

  it("ENG-TC-002 excludes build/, traveler, lock, layouts, node_modules, .git and nested modules", () => {
    const root = tempCopy();
    const before = buildModel(root).modules;
    write(root, "plat/drv/test/build/x.o", "x");
    write(root, "plat/drv/test/node_modules/a/index.js", "x");
    write(root, "plat/drv/test/.git/HEAD", "x");
    write(root, "plat/drv/facets/other.layout.json", "{}");
    write(root, "plat/drv/traveler.json", JSON.stringify({ devkit: 1, module: "plat.drv" }));
    write(root, "plat/drv/test/dist/out.js", "x");
    const after = buildModel(root).modules;
    expect(after["plat.drv"].hash).toBe(before["plat.drv"].hash);
    expect(after["plat.drv"].artifacts.some((a) => a.path.includes("build"))).toBe(false);
    // nested module files are not part of the parent, even with a catch-all glob
    edit(root, "plat/module.yaml", "docs: [README.md]", "docs: [README.md]\n  all: [\"**/*\"]");
    const plat = buildModel(root).modules.plat;
    expect(plat.artifacts.map((a) => a.path)).toEqual(["README.md", "module.yaml"]);
  });

  it("ENG-TC-002 changes when an artifact changes; a module without `artifacts` hashes its whole dir", () => {
    const root = tempCopy();
    const h0 = buildModel(root).modules["plat.drv"].hash;
    edit(root, "plat/drv/src/drv.c", "2150", "2151");
    expect(buildModel(root).modules["plat.drv"].hash).not.toBe(h0);
    edit(root, "plat/hal/module.yaml", /artifacts:\n  include: \[i2c.h\]\n/, "");
    write(root, "plat/hal/notes.txt", "n");
    expect(buildModel(root).modules["plat.hal"].artifacts.map((a) => a.path)).toEqual(["i2c.h", "module.yaml", "notes.txt"]);
  });

  it("ENG-TC-003 closure change propagates to dependants and stales their envs", () => {
    const root = tempCopy();
    const m0 = buildModel(root).modules;
    setTraveler(root, "plat/drv", { module: "plat.drv", records: [
      { env: "host", result: "pass", closure: m0["plat.drv"].closure, at: "t", by: "engine", cases: { "DRV-TC-001": "pass", "DRV-TC-002": "pass" } }] });
    const m1 = buildModel(root).modules;
    expect(m1["plat.drv"].verify[0].status).toBe("verified");
    expect(m1["plat.drv"].closure).toBe(closureHash(m1["plat.drv"].hash, [m1["plat.hal"].closure]));
    edit(root, "plat/hal/i2c.h", "bus", "bus v2");           // change a REQUIRED module only
    const m2 = buildModel(root).modules;
    expect(m2["plat.drv"].hash).toBe(m1["plat.drv"].hash);
    expect(m2["plat.drv"].closure).not.toBe(m1["plat.drv"].closure);
    expect(m2["plat.drv"].verify[0].status).toBe("stale");
    expect(m2["plat.drv"].tests[0].result).toBe("stale");
    expect(m2["prod.app"].closure).not.toBe(m1["prod.app"].closure); // transitive
    expect(m2["plat.port"].closure).not.toBe(m1["plat.port"].closure); // implements counts too
  });
});

describe("trust rules", () => {
  it("ENG-TC-004 env and module status follow the SPEC table", () => {
    const rec = (result: "pass" | "fail", closure = "C") => ({ env: "e", result, closure, at: "t", by: "x" });
    expect(envStatus(undefined, "C")).toBe("unverified");
    expect(envStatus(rec("pass"), "C")).toBe("verified");
    expect(envStatus(rec("fail"), "C")).toBe("failed");
    expect(envStatus(rec("pass", "OLD"), "C")).toBe("stale");
    expect(envStatus(rec("fail", "OLD"), "C")).toBe("stale");
    const table: [Parameters<typeof moduleStatus>[0], string][] = [
      [[], "none"], [["verified"], "verified"], [["verified", "verified"], "verified"],
      [["verified", "failed", "stale"], "failed"], [["stale", "verified"], "stale"], [["stale", "unverified"], "stale"],
      [["verified", "unverified"], "partial"], [["unverified"], "unverified"], [["unverified", "unverified"], "unverified"],
    ];
    for (const [envs, want] of table) expect(moduleStatus(envs), envs.join(",")).toBe(want);
    expect(testResult(undefined, "T", "C")).toBe("not-run");
    expect(testResult({ ...rec("pass"), cases: { T: "fail" } }, "T", "C")).toBe("fail");
    expect(testResult({ ...rec("pass"), cases: { T: "pass" } }, "T", "OLD")).toBe("stale");
    expect(testResult({ ...rec("pass"), cases: {} }, "T", "C")).toBe("not-run");
    expect(testResult(rec("pass"), "T", "C")).toBe("pass"); // record without cases (manual attestation)
  });

  it("ENG-TC-004 module status and test results come from the latest traveler record", () => {
    const root = tempCopy();
    const c = buildModel(root).modules["plat.drv"].closure;
    setTraveler(root, "plat/drv", { module: "plat.drv", records: [
      { env: "host", result: "fail", closure: c, at: "1", by: "engine", cases: { "DRV-TC-001": "fail" } },
      { env: "host", result: "pass", closure: c, at: "2", by: "engine", cases: { "DRV-TC-001": "pass", "DRV-TC-002": "pass" } }] });
    const v = buildModel(root).modules["plat.drv"];
    expect(v.verify.map((e) => e.status)).toEqual(["verified", "unverified"]);
    expect(v.status).toBe("partial");
    expect(v.tests.map((t) => t.result)).toEqual(["pass", "pass", "not-run"]);
    expect(v.verify[0].record).toEqual({ result: "pass", at: "2", by: "engine", key: c });
  });

  it("ENG-TC-005 node review is approved / changed / new by block hash; module approval by module hash", () => {
    const root = tempCopy();
    const rt0 = facet(buildModel(root), "plat.drv", "runtime");
    const h = (id: string) => rt0.nodes.find((n) => n.id === id)!.hash;
    const m0 = buildModel(root).modules["plat.drv"];
    setTraveler(root, "plat/drv", { module: "plat.drv", approvals: [
      { scope: "module", hash: m0.hash, by: "human", at: "t" },
      { scope: "facet:runtime#start", hash: h("start"), by: "human", at: "t" },
      { scope: "facet:runtime#cmd", hash: h("cmd"), by: "human", at: "t" }] });
    let m = buildModel(root);
    let review = Object.fromEntries(facet(m, "plat.drv", "runtime").nodes.map((n) => [n.id, n.review]));
    expect(review).toMatchObject({ start: "approved", cmd: "approved", bus: "new" });
    expect(m.modules["plat.drv"].approved).toBe(true);
    // changing cmd's text (its markdown section) changes its hash; changing an outgoing edge of start changes start
    edit(root, "plat/drv/facets/runtime.md", "Writes 0x2400.", "Writes 0x2C06.");
    edit(root, "plat/drv/facets/runtime.facet.yaml", "{ from: start, to: cmd, kind: flow }", "{ from: start, to: cmd, kind: flow, label: go }");
    m = buildModel(root);
    review = Object.fromEntries(facet(m, "plat.drv", "runtime").nodes.map((n) => [n.id, n.review]));
    expect(review).toMatchObject({ start: "changed", cmd: "changed", bus: "new" });
    expect(m.modules["plat.drv"].approved).toBe(false); // facet file is an artifact
    expect(facet(m, "plat.drv", "overview").nodes.every((n) => n.review === "n/a")).toBe(true);
  });

  it("ENG-TC-005 node hash covers the SPEC fields and sorted outgoing edges only", () => {
    const n = { id: "a", kind: "step", label: "A" };
    const e1 = [{ from: "a", to: "b", kind: "flow" }, { from: "a", to: "c", kind: "uses", label: "x" }, { from: "z", to: "a", kind: "flow" }];
    expect(nodeHash(n, e1)).toBe(nodeHash(n, [e1[1], e1[0]]));                         // order-insensitive
    expect(nodeHash(n, e1)).toBe(nodeHash(n, e1.slice(0, 2)));                          // incoming edges ignored
    expect(nodeHash({ ...n, tags: ["t"] } as never, e1)).toBe(nodeHash(n, e1));          // tags not covered
    expect(nodeHash({ ...n, detail: "d" }, e1)).not.toBe(nodeHash(n, e1));
    expect(nodeHash(n, e1)).toMatch(/^[0-9a-f]{16}$/);
    expect(canonicalJson({ b: 1, a: [1, { d: undefined, c: 2 }] })).toBe('{"a":[1,{"c":2}],"b":1}');
  });
});

describe("derived facets", () => {
  const m = buildModel(MINI);

  it("ENG-TC-006 facet order: authored first, then derived in §3.1 order; default facet", () => {
    expect(m.modules["plat.drv"].facets.map((f) => [f.id, f.derived])).toEqual([
      ["runtime", false], ["overview", true], ["interfaces", true], ["requirements", true], ["tests", true], ["anatomy", true]]);
    expect(m.modules["plat.drv"].defaultFacet).toBe("runtime");
    expect(m.modules["prod.app"].defaultFacet).toBe("main");
    expect(m.modules.plat.defaultFacet).toBe("overview");
    expect(m.modules.workspace.facets.map((f) => f.id)).toEqual(["context", "overview", "anatomy", "system", "work"]);
  });

  it("ENG-TC-006 overview of a composite: child modules wired through interfaces; external providers drillable", () => {
    const o = facet(m, "plat", "overview");
    expect(o.nodes.map((n) => n.id)).toEqual(["mod:plat.drv", "mod:plat.hal", "mod:plat.port"]);
    expect(o.nodes[0]).toMatchObject({ kind: "module", module: "plat.drv", status: "unverified" });
    expect(o.edges.map((e) => [e.from, e.kind, e.to, e.label])).toEqual([
      ["mod:plat.drv", "uses", "mod:plat.hal", "bus"], ["mod:plat.port", "provides", "mod:plat.hal", "i2c_bus"]]);
    const p = facet(m, "prod", "overview");
    expect(p.nodes.find((n) => n.id === "iface:plat.drv#sensor_api")).toMatchObject({ kind: "interface", module: "plat.drv", tags: ["external"] });
    expect(p.edges).toEqual([expect.objectContaining({ from: "mod:prod.app", to: "iface:plat.drv#sensor_api", kind: "uses" })]);
    const w = facet(m, "workspace", "overview");
    expect(w.edges.map((e) => [e.from, e.kind, e.to])).toEqual([["mod:prod", "uses", "mod:plat"]]);
  });

  it("ENG-TC-006 overview of a leaf and the interfaces facet (ICD with operations)", () => {
    const o = facet(m, "plat.drv", "overview");
    expect(o.nodes.map((n) => n.id)).toEqual(["self", "iface:plat.drv#sensor_api", "iface:plat.hal#i2c_bus"]);
    expect(o.nodes[2]).toMatchObject({ module: "plat.hal", tags: ["required", "external"] });
    expect(o.edges.map((e) => [e.from, e.kind, e.to, e.label])).toEqual([
      ["self", "provides", "iface:plat.drv#sensor_api", undefined], ["self", "uses", "iface:plat.hal#i2c_bus", "bus"]]);
    const i = facet(m, "plat.drv", "interfaces");
    expect(i.nodes.find((n) => n.id === "iface:plat.hal#i2c_bus")!.detail).toContain("`int write(uint8_t addr, const uint8_t* d, size_t n)` — Write bytes");
    const port = facet(m, "plat.port", "interfaces");
    expect(port.edges).toEqual([expect.objectContaining({ from: "self", to: "iface:plat.hal#i2c_bus", kind: "provides" })]);
  });

  it("ENG-TC-006 requirements facet: traces up and down, tests verify", () => {
    const r = facet(m, "plat.drv", "requirements");
    expect(r.nodes.find((n) => n.id === "req:DRV-REQ-001")!.data).toEqual({
      text: "The driver shall return temperature in centi-degrees.", parent: "APP-REQ-001", module: "plat.drv" });
    expect(r.nodes.find((n) => n.id === "req:APP-REQ-001")).toMatchObject({ module: "prod", tags: ["external"] });
    expect(r.edges.map((e) => `${e.from} ${e.kind} ${e.to}`)).toEqual(expect.arrayContaining([
      "req:DRV-REQ-001 traces req:APP-REQ-001", "tc:DRV-TC-001 verifies req:DRV-REQ-001", "tc:DRV-TC-003 verifies req:DRV-REQ-001"]));
    const up = facet(m, "prod", "requirements");
    expect(up.edges.map((e) => `${e.from} ${e.kind} ${e.to}`)).toEqual(["req:DRV-REQ-001 traces req:APP-REQ-001"]);
    expect(up.nodes.find((n) => n.id === "req:DRV-REQ-001")).toMatchObject({ module: "plat.drv" });
  });

  it("ENG-TC-006 tests facet: group per env, tests inside with result, data per SPEC", () => {
    const t = facet(m, "plat.drv", "tests");
    expect(t.nodes.filter((n) => n.kind === "group").map((n) => [n.id, n.status])).toEqual([["env:host", "unverified"], ["env:hw:bench", "unverified"]]);
    const tc = t.nodes.find((n) => n.id === "tc:DRV-TC-001")!;
    expect(tc).toMatchObject({ kind: "test", group: "env:host", status: "not-run" });
    expect(Object.keys(tc.data!).sort()).toEqual(["checks", "env", "file", "function", "kind", "result", "setup", "verifies"]);
    expect(t.nodes.find((n) => n.id === "tc:DRV-TC-003")!.group).toBe("env:hw:bench");
  });

  it("ENG-TC-006 anatomy facet: group per role, artifact per file, lock record", () => {
    const a = facet(m, "plat.drv", "anatomy");
    expect(a.nodes.filter((n) => n.kind === "group").map((n) => n.id)).toEqual(
      ["role:manifest", "role:source", "role:include", "role:requirements", "role:testplan", "role:tests", "role:facets", "role:records"]);
    const f = a.nodes.find((n) => n.id === "file:src/drv.c")!;
    expect(f).toMatchObject({ kind: "artifact", label: "src/drv.c", group: "role:source" });
    expect(Object.keys(f.data!).sort()).toEqual(["path", "role", "sha256"]);
    expect(a.nodes.some((n) => n.id === "file:module.lock.json")).toBe(true);
    expect(a.nodes.some((n) => n.label.includes("build/"))).toBe(false);
  });

  it("ENG-TC-006 work facet (root only): releases contain items, items trace to modules", () => {
    const w = facet(m, "workspace", "work");
    expect(w.nodes.map((n) => n.id)).toEqual(["rel:R-0.1.0", "wi:WI-0001", "wi:WI-0002", "mod:plat.drv", "mod:prod.app"]);
    expect((w.nodes[1].data as { thread: unknown[] }).thread).toHaveLength(2);
    expect(w.edges.map((e) => `${e.from} ${e.kind} ${e.to}`)).toEqual([
      "rel:R-0.1.0 contains wi:WI-0001", "rel:R-0.1.0 contains wi:WI-0002",
      "wi:WI-0001 traces mod:plat.drv", "wi:WI-0002 traces mod:plat.drv", "wi:WI-0002 traces mod:prod.app"]);
    expect(m.modules.plat.facets.some((f) => f.id === "work")).toBe(false);
  });

  it("ENG-TC-006 facet file names: <id>.facet.yaml, optional numeric ordering prefix", () => {
    const d = diagnosticsAfter((r) => {
      write(r, "facets/01-b.facet.yaml", "facet: 1\nid: b\nviewpoint: docs\ntitle: B\nnodes: []\n");
      write(r, "facets/zz.facet.yaml", "facet: 1\nid: other\nviewpoint: docs\ntitle: Z\nnodes: []\n");
    });
    expect(d.filter((x) => x.code === "facet-id-mismatch").map((x) => x.message)).toEqual([expect.stringContaining("zz.facet.yaml")]);
  });

  it("ENG-TC-006 an authored facet with a derived id wins", () => {
    const root = tempCopy();
    write(root, "plat/drv/facets/overview.facet.yaml", "facet: 1\nid: overview\nviewpoint: overview\ntitle: Mine\nnodes:\n  - { id: a, kind: note, label: hi }\n");
    const f = buildModel(root).modules["plat.drv"].facets;
    expect(f.filter((x) => x.id === "overview")).toEqual([expect.objectContaining({ derived: false, title: "Mine" })]);
  });

  it("ENG-TC-006 authored nodes: drill targets resolved, module nodes carry status, layout attached", () => {
    const rt = facet(m, "plat.drv", "runtime");
    const n = Object.fromEntries(rt.nodes.map((x) => [x.id, x]));
    expect(n.icd).toMatchObject({ module: "plat.hal", facet: "plat.hal#interfaces", status: "none" });
    expect(n.tests.facet).toBe("plat.drv#tests");
    expect(n.cmd).toMatchObject({ group: "grp", source: ["src/drv.c"] });
    expect(rt.layout).toEqual({ start: { x: 0, y: 0 } });
    expect(rt.edges[0]).toEqual({ id: "e1", from: "start", to: "cmd", kind: "flow" });
  });
});

describe("diagnostics", () => {
  const cases: [string, (root: string) => void, "error" | "warn" | "info"][] = [
    ["schema", (r) => edit(r, "plat/hal/module.yaml", "layer: platform", "layer: middle"), "error"],
    ["duplicate-module-id", (r) => edit(r, "plat/port/module.yaml", "id: plat.port", "id: plat.hal"), "error"],
    ["unresolved-interface", (r) => edit(r, "prod/app/module.yaml", "plat.drv#sensor_api", "plat.drv#nope"), "error"],
    ["unresolved-drill-target", (r) => edit(r, "prod/app/facets/main.facet.yaml", "module: plat.drv", "module: plat.nope"), "error"],
    ["unresolved-drill-target", (r) => edit(r, "plat/drv/facets/runtime.facet.yaml", 'facet: "#tests"', 'facet: "#nope"'), "error"],
    ["unknown-group", (r) => edit(r, "plat/drv/facets/runtime.facet.yaml", "group: grp }", "group: start }"), "error"],
    ["dangling-edge", (r) => edit(r, "prod/app/facets/main.facet.yaml", "{ from: drv, to: show", "{ from: drv, to: ghost"), "error"],
    ["closure-cycle", (r) => edit(r, "plat/hal/module.yaml", "artifacts:", 'requires: [{ interface: "plat.drv#sensor_api" }]\nartifacts:'), "error"],
    ["lock-out-of-date", (r) => edit(r, "plat/drv/src/drv.c", "2150", "1"), "warn"],
    ["lock-missing", (r) => fs.rmSync(path.join(r, "plat/hal/module.lock.json")), "info"],
    ["test-unknown-requirement", (r) => edit(r, "plat/drv/testplan.yaml", "verifies: [DRV-REQ-002]", "verifies: [DRV-REQ-999]"), "error"],
    ["requirement-unknown-parent", (r) => edit(r, "plat/drv/requirements.yaml", "parent: APP-REQ-001", "parent: APP-REQ-404"), "warn"],
    ["requirement-unverified", () => {}, "info"],
    ["test-unknown-env", (r) => edit(r, "plat/drv/testplan.yaml", "env: \"hw:bench\"", "env: hil"), "error"],
    ["release-scope-changed", (r) => edit(r, "work/releases/R-0.1.0.yaml", "items: [WI-0001, WI-0002]", "items: [WI-0001]"), "error"],
    ["work-item-not-in-release", (r) => edit(r, "work/releases/R-0.1.0.yaml", "items: [WI-0001, WI-0002]", "items: [WI-0001]"), "error"],
    ["work-item-without-locked-release", (r) => edit(r, "work/releases/R-0.1.0.yaml", "status: locked", "status: planning"), "error"],
    ["work-unknown-module", (r) => edit(r, "work/items/WI-0002.yaml", "prod.app]", "prod.gone]"), "error"],
    ["unknown-node-kind", (r) => edit(r, "prod/app/facets/main.facet.yaml", "kind: start", "kind: blob"), "warn"],
    ["parse", (r) => write(r, "plat/drv/testplan.yaml", "tests: [\n  - nope: : :"), "error"],
  ];
  it("ENG-TC-007 the fixture is clean (no errors or warnings)", () => {
    expect(buildModel(MINI).diagnostics.filter((d) => d.code !== "doc-depth")).toEqual([ // doc-depth: ENG-TC-037
      { level: "info", code: "requirement-unverified", message: "APP-REQ-001 has no test verifying it", module: "prod" }]);
  });
  for (const [code, mutate, level] of cases) {
    it(`ENG-TC-007 reports ${code}`, () => {
      const d = diagnosticsAfter(mutate);
      expect(d.filter((x) => x.code === code).map((x) => x.level)).toContain(level);
    });
  }
  it("ENG-TC-007 never throws on broken or partial content", () => {
    const d = diagnosticsAfter((r) => {
      write(r, "plat/drv/facets/broken.facet.yaml", "::: not yaml [");
      write(r, "plat/drv/facets/empty.facet.yaml", "");
      write(r, "plat/extra/module.yaml", "title: no id here\n");
      write(r, "plat/drv/traveler.json", "{ nope");
      write(r, "work/items/WI-0003.yaml", "id: WI-0003\n");
      edit(r, "devkit.workspace.yaml", "  - { id: prod, path: prod }", "  - { id: prod, path: prod }\n  - { id: ghost, path: ghost }");
    });
    expect(codes(d)).toEqual(expect.arrayContaining(["parse", "schema", "repo-missing-module"]));
    expect(() => buildModel(path.join(ENGINE_DIR, "src"))).not.toThrow(); // not a workspace at all
  });
});

describe("work", () => {
  it("ENG-TC-008 validates releases and items; scope hash formula", () => {
    expect(scopeHash(["WI-0002", "WI-0001"])).toBe("sha256:" + sha256Hex("WI-0001\nWI-0002"));
    const m = buildModel(MINI);
    expect(m.work.items.map((i) => i.id)).toEqual(["WI-0001", "WI-0002"]);
    expect(m.work.releases[0]).toMatchObject({ id: "R-0.1.0", status: "locked" });
    expect(m.work.items[0].thread![1]).toMatchObject({ kind: "question", open: true });
    const d = diagnosticsAfter((r) => {
      edit(r, "work/items/WI-0002.yaml", "status: planned", "status: done");
      edit(r, "work/items/WI-0002.yaml", "release: R-0.1.0", "release: R-9");
    });
    expect(codes(d)).toEqual(expect.arrayContaining(["work-unknown-release", "work-item-without-locked-release", "release-item-mismatch"]));
    const planning = diagnosticsAfter((r) => {
      edit(r, "work/releases/R-0.1.0.yaml", "status: locked", "status: planning");
      edit(r, "work/items/WI-0001.yaml", "status: in_progress", "status: planned");
      edit(r, "work/releases/R-0.1.0.yaml", "items: [WI-0001, WI-0002]", "items: [WI-0002, WI-0001]");
    });
    expect(planning.filter((x) => x.level === "error")).toEqual([]);
    expect(codes(diagnosticsAfter((r) => edit(r, "work/releases/R-0.1.0.yaml", "status: locked", "status: released")))).toContain("release-items-not-done");
  });
});

describe("model", () => {
  it("ENG-TC-009 has the SPEC §5 shape", () => {
    const m = buildModel(MINI, { now: NOW });
    expect(Object.keys(m).sort()).toEqual(["diagnostics", "docs", "feedback", "generatedAt", "modules", "devkit", "work", "workspace"]);
    expect(m.generatedAt).toBe("2026-12-18T00:00:00.000Z");
    expect(m.workspace).toEqual({ name: "mini", title: "Mini fixture workspace", summary: "Two repos, a HAL interface, a driver, a port and a product app.", root: "workspace",
      repos: [{ id: "plat", path: "plat", module: "plat", versions: [], work: null }, { id: "prod", path: "prod", module: "prod", versions: [], work: null }],
      devkit: expect.objectContaining({ foundation: "foundation", same: false }) });
    const allowed = new Set(["id", "title", "kind", "layer", "summary", "description", "language", "repo", "origin", "path", "parent", "children",
      "provides", "requires", "implements", "artifacts", "hash", "closure", "requirements", "tests", "verify", "status", "approved", "sinceApproval", "readme", "readmeFile", "facets", "defaultFacet", "entries", "settings"]);
    const nodeKeys = new Set(["id", "kind", "label", "detail", "doc", "module", "facet", "source", "group", "tags", "style", "hash", "review", "status", "data"]);
    for (const v of Object.values(m.modules)) {
      for (const k of Object.keys(v)) expect(allowed.has(k), k).toBe(true);
      expect(v.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(v.closure).toMatch(/^sha256:[0-9a-f]{64}$/);
      for (const f of v.facets) {
        expect(Object.keys(f).every((k) => ["id", "viewpoint", "title", "summary", "derived", "direction", "nodes", "edges", "layout", "draft"].includes(k))).toBe(true);
        const ids = new Set(f.nodes.map((n) => n.id));
        expect(ids.size).toBe(f.nodes.length);
        for (const n of f.nodes) {
          for (const k of Object.keys(n)) expect(nodeKeys.has(k), k).toBe(true);
          if (n.module) expect(m.modules[n.module], n.module).toBeDefined();
          if (n.group) expect(ids.has(n.group)).toBe(true);
        }
        for (const e of f.edges) expect(ids.has(e.from) && ids.has(e.to), `${f.id} ${e.id}`).toBe(true);
      }
    }
    expect(m.modules["prod.app"].requires).toEqual([{ interface: "plat.drv#sensor_api", as: "sensor", resolved: true }]);
  });

  it("ENG-TC-010 validates with the workspace's foundation schemas, else the bundled copy", () => {
    const ws = loadWorkspace(MINI);
    expect(ws.schemaSource).toBe(BUNDLED_SCHEMA_DIR);
    const root = tempCopy();
    fs.mkdirSync(path.join(root, "foundation/schemas"), { recursive: true });
    // a stricter workspace schema: requires a field the fixture does not have
    const strict = JSON.parse(fs.readFileSync(path.join(BUNDLED_SCHEMA_DIR, "module.schema.json"), "utf8"));
    strict.required.push("owner");
    write(root, "foundation/schemas/module.schema.json", JSON.stringify(strict));
    expect(buildModel(root).diagnostics.filter((d) => d.code === "schema").length).toBeGreaterThan(0);
  });

  it("ENG-TC-010 reads schemas from the workspace file's foundation path (dev kit elsewhere)", () => {
    const root = tempCopy();
    fs.mkdirSync(path.join(root, "kit/foundation/schemas"), { recursive: true });
    const strict = JSON.parse(fs.readFileSync(path.join(BUNDLED_SCHEMA_DIR, "module.schema.json"), "utf8"));
    strict.required.push("owner");
    write(root, "kit/foundation/schemas/module.schema.json", JSON.stringify(strict));
    const wsFile = path.join(root, "devkit.workspace.yaml");
    fs.writeFileSync(wsFile, fs.readFileSync(wsFile, "utf8") + "foundation: kit/foundation\n");
    expect(loadWorkspace(root).schemaSource).toContain(path.join("kit", "foundation", "schemas"));
    expect(buildModel(root).diagnostics.filter((d) => d.code === "schema").length).toBeGreaterThan(0);
  });

  it("ENG-TC-010 bundled schemas match foundation/schemas when the engine sits in its workspace", () => {
    const foundation = path.resolve(ENGINE_DIR, "..", "foundation", "schemas");
    for (const n of SCHEMA_NAMES) {
      const bundled = fs.readFileSync(path.join(BUNDLED_SCHEMA_DIR, `${n}.schema.json`), "utf8");
      if (fs.existsSync(foundation)) expect(fs.readFileSync(path.join(foundation, `${n}.schema.json`), "utf8"), n).toBe(bundled);
      expect(JSON.parse(bundled).$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    }
  });

  it("ENG-TC-009 moduleHash/expandArtifacts agree with the model", () => {
    const b = buildWorkspace(MINI);
    const m = b.modules.get("plat.drv")!;
    expect(moduleHash(expandArtifacts(m))).toBe(b.model.modules["plat.drv"].hash);
  });
});

describe("block text from markdown", () => {
  it("ENG-TC-011 a node's text is its markdown section; editing the section changes the node hash", () => {
    const root = tempCopy();
    const node = () => buildModel(root).modules["plat.drv"].facets.find((f) => f.id === "runtime")!.nodes.find((n) => n.id === "cmd")!;
    expect(node().doc).toEqual({ path: "plat/drv/facets/runtime.md", anchor: "cmd", markdown: "Writes 0x2400." });
    const before = node().hash;
    edit(root, "plat/drv/facets/runtime.md", "Writes 0x2400.", "Writes 0x2400, then waits 15 ms.");
    expect(node().doc!.markdown).toBe("Writes 0x2400, then waits 15 ms.");
    expect(node().hash).not.toBe(before);
  });
  it("ENG-TC-011 a module node without doc shows the target module's README", () => {
    const root = tempCopy();
    write(root, "plat/drv/README.md", "# Sensor driver\n\nReads the sensor over I2C.\n");
    const drv = buildModel(root).modules["prod.app"].facets.find((f) => f.id === "main")!.nodes.find((n) => n.id === "drv")!;
    expect(drv.doc).toEqual({ path: "plat/drv/README.md", markdown: "# Sensor driver\n\nReads the sensor over I2C." });
    expect(buildModel(root).modules["plat.drv"].readme).toContain("Reads the sensor");
  });
  it("ENG-TC-032 a module doc is <module-name>.md; README.md is still read (info doc-readme-name); repo roots keep README.md", () => {
    const root = tempCopy();
    write(root, "plat/drv/README.md", "# Old name\n");
    let b = buildWorkspace(root);
    expect(b.model.modules["plat.drv"]).toMatchObject({ readme: "# Old name", readmeFile: "README.md" });
    expect(b.model.diagnostics.filter((d) => d.code === "doc-readme-name").map((d) => [d.level, d.module])).toEqual([["info", "plat.drv"]]);
    write(root, "plat/drv/drv.md", "# Sensor driver\n");
    b = buildWorkspace(root);
    expect(b.model.modules["plat.drv"]).toMatchObject({ readme: "# Sensor driver", readmeFile: "drv.md" });
    expect(codes(b.model.diagnostics)).not.toContain("doc-readme-name");
    const drv = b.model.modules["prod.app"].facets.find((f) => f.id === "main")!.nodes.find((n) => n.id === "drv")!;
    expect(drv.doc?.path).toBe("plat/drv/drv.md");
    write(root, "plat/plat.md", "# not the repo doc\n");
    expect(buildModel(root).modules.plat).toMatchObject({ readmeFile: "README.md" }); // a repo root keeps README.md
  });
  it("ENG-TC-011 warns on inline detail and on a missing section; finds heading slugs too", () => {
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/drv/facets/runtime.facet.yaml", "doc: facets/runtime.md#cmd", "detail: inline words")))).toContain("inline-detail");
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/drv/facets/runtime.facet.yaml", "runtime.md#cmd", "runtime.md#nope")))).toContain("doc-missing");
    expect(section("# T\n\n## Send command\n\nA\n\n## Next\n\nB\n", "send-command")).toBe("A");
    expect(section("<a id=\"x\"></a>\n### X\n\nOne\n#### Sub\n\nTwo\n### Y\n", "x")).toBe("One\n#### Sub\n\nTwo");
  });
});

describe("feedback and drafts", () => {
  it("ENG-TC-012 the model carries feedback and drafts; neither changes a module hash", () => {
    const root = tempCopy();
    const hash = () => buildModel(root).modules["plat.drv"].hash;
    const before = hash();
    write(root, "plat/drv/feedback.yaml", "devkit: 1\nmodule: plat.drv\nitems:\n  - { id: FB-20261219-a1b2, at: '2026-12-19T10:00:00Z', by: human, facet: runtime, block: cmd, text: Name the retry limit, status: open }\n");
    write(root, "plat/drv/facets/runtime.draft.yaml", "devkit: 1\nfacet: runtime\nnodes:\n  - { op: add, id: d-1, kind: step, label: Check CRC }\n");
    const m = buildModel(root);
    expect(m.feedback).toEqual([expect.objectContaining({ id: "FB-20261219-a1b2", module: "plat.drv", block: "cmd", status: "open" })]);
    expect(m.modules["plat.drv"].facets.find((f) => f.id === "runtime")!.draft!.nodes![0].label).toBe("Check CRC");
    expect(hash()).toBe(before);
    expect(m.diagnostics.filter((d) => d.code === "schema")).toEqual([]);
  });
});

describe("node style hints", () => {
  it("ENG-TC-013 style is schema-checked, passed through and hashed", () => {
    const root = tempCopy();
    const node = () => buildModel(root).modules["plat.drv"].facets.find((f) => f.id === "runtime")!.nodes.find((n) => n.id === "ok")!;
    const before = node().hash;
    expect(node().style).toBeUndefined();
    edit(root, "plat/drv/facets/runtime.facet.yaml", "label: CRC ok?, group: grp }", "label: CRC ok?, group: grp, style: { shape: hexagon, accent: amber, icon: shield } }");
    expect(node().style).toEqual({ shape: "hexagon", accent: "amber", icon: "shield" });
    expect(node().hash).not.toBe(before);
    expect(buildModel(root).diagnostics.filter((d) => d.code === "schema")).toEqual([]);
    expect(nodeHash({ id: "a", kind: "step", label: "A", style: { shape: "cloud" } }, [])).not.toBe(nodeHash({ id: "a", kind: "step", label: "A" }, []));
    edit(root, "plat/drv/facets/runtime.facet.yaml", "shape: hexagon", "shape: blob");
    expect(codes(buildModel(root).diagnostics)).toContain("schema");
  });
});

describe("repo versions", () => {
  const manifest = (repo: string, version: string, modules: Record<string, string> = {}) =>
    JSON.stringify({ devkit: 1, repo, version, at: "2026-12-19T00:00:00Z", modules });

  it("ENG-TC-020 version arithmetic (VER-1..4)", () => {
    expect(parseVersion("0.4.0")).toEqual([0, 4, 0]);
    expect(parseVersion("65535.65535.65535")).toEqual([65535, 65535, 65535]);
    for (const bad of ["1.2", "1.2.3.4", "01.2.3", "1.2.65536", "v1.2.3", 1]) expect(parseVersion(bad)).toBeUndefined();
    expect(bumpVersion("0.4.7", "patch")).toBe("0.4.8");
    expect(bumpVersion("0.4.7", "minor")).toBe("0.5.0");
    expect(bumpVersion("0.4.7", "major")).toBe("1.0.0");
    expect(() => bumpVersion("0.0.65535", "patch")).toThrow(/65535/);
    expect(["0.10.0", "0.9.1", "0.9.0", "1.0.0"].sort(compareVersions)).toEqual(["0.9.0", "0.9.1", "0.10.0", "1.0.0"]);
  });

  it("ENG-TC-020 version only on repo modules, in the model with its manifests", () => {
    const root = tempCopy();
    edit(root, "plat/module.yaml", "kind: repo", "kind: repo\nversion: 1.2.3");
    let m = buildModel(root);
    expect(m.workspace.repos[0]).toEqual({ id: "plat", path: "plat", module: "plat", version: "1.2.3", versions: [], work: null });
    expect(m.diagnostics).toContainEqual(expect.objectContaining({ code: "version-manifest-missing", module: "plat", level: "info" }));
    write(root, "plat/work/versions/1.2.3.json", manifest("plat", "1.2.3"));
    write(root, "plat/work/versions/1.2.0.json", manifest("plat", "1.2.0"));
    write(root, "plat/work/versions/1.1.0.json", manifest("prod", "1.10.0"));
    m = buildModel(root);
    expect(m.workspace.repos[0]).toMatchObject({ version: "1.2.3", versions: ["1.2.0", "1.2.3", "1.10.0"], work: "plat/work" });
    expect(codes(m.diagnostics)).not.toContain("version-manifest-missing");
    expect(codes(m.diagnostics)).toEqual(expect.arrayContaining(["version-manifest-name", "version-manifest-repo"]));
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/drv/module.yaml", "kind: driver", "kind: driver\nversion: 0.1.0")))).toContain("repo-only-field");
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/module.yaml", "kind: repo", "kind: repo\nversion: 1.2.65536")))).toContain("version-invalid");
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/module.yaml", "kind: repo", "kind: repo\nversion: 1.2")))).toContain("schema");
    expect(codes(diagnosticsAfter((r) => write(r, "plat/work/versions/1.0.0.json", JSON.stringify({ devkit: 1, repo: "plat", version: "1.0.0" }))))).toContain("schema");
  });
});

describe("work in its repo", () => {
  const item = (id: string, release: string, status = "planned") =>
    `id: ${id}\ntitle: Item ${id}\ntype: chore\nstatus: ${status}\nrelease: ${release}\ntouches: [plat.drv]\n`;
  const rel = (id: string, items: string[]) => `id: ${id}\ntitle: Rel ${id}\nstatus: planning\nitems: [${items.join(", ")}]\n`;

  it("ENG-TC-021 merges every repo's work/ with the workspace's, each tagged with its repo", () => {
    const root = tempCopy();
    write(root, "plat/work/items/WI-0100.yaml", item("WI-0100", "R-0.9.0"));
    write(root, "plat/work/releases/R-0.9.0.yaml", rel("R-0.9.0", ["WI-0100", "WI-0101"]));
    write(root, "prod/work/items/WI-0101.yaml", item("WI-0101", "R-0.9.0")); // a release may list items of another repo
    const m = buildModel(root);
    expect(m.work.items.map((i) => [i.id, i.repo])).toEqual([["WI-0001", null], ["WI-0002", null], ["WI-0100", "plat"], ["WI-0101", "prod"]]);
    expect(m.work.releases.map((r) => [r.id, r.repo])).toEqual([["R-0.1.0", null], ["R-0.9.0", "plat"]]);
    expect(m.workspace.repos.map((r) => r.work)).toEqual(["plat/work", "prod/work"]);
    expect(m.diagnostics.filter((d) => d.level !== "info")).toEqual([]);
    // ids are unique across the workspace
    write(root, "plat/work/items/WI-0001.yaml", item("WI-0001", "R-0.1.0"));
    const d = buildModel(root);
    expect(codes(d.diagnostics)).toContain("duplicate-work-item-id");
    expect(d.work.items.find((i) => i.id === "WI-0001")!.repo).toBe(null);
  });

  it("ENG-TC-021 declared work dir, repo-only, and never hashed", () => {
    const root = tempCopy();
    edit(root, "plat/module.yaml", "artifacts:\n  docs: [README.md]\n", "work: tasks\n"); // default artifacts: every file
    const before = buildModel(root).modules.plat.hash;
    write(root, "plat/tasks/items/WI-0100.yaml", item("WI-0100", "R-0.9.0"));
    write(root, "plat/tasks/releases/R-0.9.0.yaml", rel("R-0.9.0", ["WI-0100"]));
    write(root, "plat/work/items/WI-0200.yaml", item("WI-0200", "R-0.9.0")); // not the declared dir: an ordinary file
    const m = buildModel(root);
    expect(m.work.items.map((i) => i.id)).toEqual(["WI-0001", "WI-0002", "WI-0100"]);
    expect(m.modules.plat.artifacts.map((a) => a.path)).not.toContain("tasks/items/WI-0100.yaml");
    expect(m.modules.plat.artifacts.map((a) => a.path)).toContain("work/items/WI-0200.yaml");
    fs.rmSync(path.join(root, "plat/work"), { recursive: true });
    expect(buildModel(root).modules.plat.hash).toBe(before);
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/module.yaml", "kind: repo", "kind: repo\nwork: ../prod")))).toContain("work-outside-repo");
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/module.yaml", "kind: repo", "kind: repo\nwork: nope")))).toContain("work-dir-missing");
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/drv/module.yaml", "kind: driver", "kind: driver\nwork: w")))).toContain("repo-only-field");
  });

describe("work topics", () => {
  it("ENG-TC-014 items keep their topic and the work facet groups them by it", () => {
    const root = tempCopy();
    edit(root, "work/items/WI-0001.yaml", "type: feature", "type: feature\ntopic: point-and-tell");
    const m = buildModel(root);
    expect(m.work.items.find((i) => i.id === "WI-0001")!.topic).toBe("point-and-tell");
    const w = facet(m, "workspace", "work");
    expect(w.nodes.find((n) => n.id === "topic:point-and-tell")).toMatchObject({ kind: "group", label: "point-and-tell" });
    expect(w.nodes.find((n) => n.id === "wi:WI-0001")!.group).toBe("topic:point-and-tell");
    expect(w.nodes.find((n) => n.id === "wi:WI-0002")!.group).toBeUndefined();
    expect(m.diagnostics.filter((d) => d.code === "schema")).toEqual([]);
    edit(root, "work/items/WI-0001.yaml", "topic: point-and-tell", "topic: Not A Slug");
    expect(codes(buildModel(root).diagnostics)).toContain("schema");
  });
});
});

describe("dev kit and version checks", () => {
  it("ENG-TC-022 the model names the dev kit in use: the workspace's and the engine's", () => {
    const kitDir = path.resolve(ENGINE_DIR, "..");
    const kitVersion = (/^version: (.+)$/m.exec(fs.readFileSync(path.join(kitDir, "module.yaml"), "utf8")) ?? [])[1];
    const m = buildModel(MINI);
    expect(m.workspace.devkit).toEqual({ foundation: "foundation", engine: { path: path.relative(MINI, kitDir).split(path.sep).join("/"), ...(kitVersion ? { version: kitVersion } : {}) }, same: false });
    const root = tempCopy();
    write(root, "kit/module.yaml", "devkit: 1\nid: kit\ntitle: Kit\nkind: repo\nversion: 9.9.9\nlayer: platform\nsummary: A dev kit.\n");
    write(root, "kit/foundation/README.md", "# foundation\n");
    edit(root, "devkit.workspace.yaml", "repos:", "foundation: kit/foundation\nrepos:\n  - { id: kit, path: kit }");
    const k = buildModel(root);
    expect(k.workspace.devkit).toMatchObject({ foundation: "kit/foundation", installed: { path: "kit", repo: "kit", version: "9.9.9" }, same: false });
    expect(codes(k.diagnostics)).toContain("devkit-version-differs");
  });

  it("ENG-TC-023 a module changed since the current version's manifest warns version-not-bumped", () => {
    const root = tempCopy();
    edit(root, "plat/module.yaml", "kind: repo", "kind: repo\nversion: 0.1.0");
    const before = buildModel(root);
    const modules = Object.fromEntries(Object.values(before.modules).filter((x) => x.repo === "plat").map((x) => [x.id, x.hash]));
    write(root, "plat/work/versions/0.1.0.json", JSON.stringify({ devkit: 1, repo: "plat", version: "0.1.0", at: "2026-12-19T00:00:00Z", modules }));
    let m = buildModel(root);
    expect(codes(m.diagnostics)).not.toContain("version-not-bumped");
    expect(m.workspace.repos[0].changed).toEqual([]);
    edit(root, "plat/README.md", /$/, "\nmore\n");
    m = buildModel(root);
    expect(m.diagnostics).toContainEqual(expect.objectContaining({ code: "version-not-bumped", level: "warn", module: "plat" }));
    expect(m.workspace.repos[0].changed).toEqual(["plat"]);
    expect(m.workspace.repos[1].changed).toBeUndefined(); // prod has no version
  });

describe("system facet", () => {
  it("ENG-TC-015 the root gets one canvas of the whole workspace: nested containers, rich leaf cards, wiring", () => {
    const m = buildModel(MINI);
    expect(m.modules.plat.facets.some((f) => f.id === "system")).toBe(false);
    const s = facet(m, "workspace", "system");
    expect(s).toMatchObject({ derived: true, viewpoint: "system" });
    const box = s.nodes.find((n) => n.id === "box:plat")!;
    expect(box).toMatchObject({ kind: "group", module: "plat" });
    const drv = s.nodes.find((n) => n.id === "mod:plat.drv")!;
    expect(drv).toMatchObject({ kind: "module", module: "plat.drv", group: "box:plat" });
    expect(drv.data).toMatchObject({ kind: expect.any(String), layer: expect.any(String), tests: { total: m.modules["plat.drv"].tests.length } });
    expect((drv.data as { requires: string[] }).requires).toEqual(m.modules["plat.drv"].requires.map((r) => r.interface));
    expect(s.nodes.filter((n) => n.kind === "module").every((n) => !m.modules[n.module!].children.length)).toBe(true);
    expect(s.edges.length).toBeGreaterThan(0);
    expect(s.edges.every((e) => e.kind === "uses" && e.from.startsWith("mod:"))).toBe(true);
    expect(s.edges.some((e) => e.from === "mod:plat.drv")).toBe(true);
  });
});
});

describe("code in the module", () => {
  it("ENG-TC-024 reads one artifact, and only an artifact", () => {
    const root = tempCopy();
    const b = buildWorkspace(root);
    const a = b.model.modules["plat.drv"].artifacts.find((x) => x.path.endsWith(".c"))!;
    const f = readArtifact(b, "plat.drv", a.path);
    expect(f).toMatchObject({ module: "plat.drv", path: a.path, role: a.role, sha256: a.sha256, language: "c" });
    expect(f.text).toBe(read(root, `plat/drv/${a.path}`));
    expect(readArtifact(b, "plat.drv", `${a.path}:3`).path).toBe(a.path);
    expect(splitSourceRef("src/x.c#L42")).toEqual({ path: "src/x.c", line: 42 });
    expect(languageOf("CMakeLists.txt")).toBe("cmake");
    const err = (mod: string, p: string) => { try { readArtifact(b, mod, p); return 0; } catch (e) { return (e as ArtifactError).status; } };
    expect(err("nope", a.path)).toBe(404);
    expect(err("plat.drv", "../module.yaml")).toBe(404);       // not in the list, whatever it points at
    expect(err("plat.drv", "traveler.json")).toBe(404);        // excluded from artifacts
    expect(err("plat", "drv/module.yaml")).toBe(404);          // a child module's file is not the parent's
    write(root, "plat/drv/src/blob.c", "ab\0cd");
    write(root, "plat/drv/src/big.c", "x".repeat(1_000_010));
    const b2 = buildWorkspace(root);
    expect(readArtifact(b2, "plat.drv", "src/blob.c")).toMatchObject({ binary: true });
    expect(readArtifact(b2, "plat.drv", "src/blob.c").text).toBeUndefined();
    const big = readArtifact(b2, "plat.drv", "src/big.c");
    expect(big.truncated).toBe(true);
    expect(big.text!.length).toBe(1_000_000);
    // a linked dir inside the module that points outside it (d -> elsewhere) is refused, even if globbed
    write(root, "outside/secret.c", "int key = 42;\n");
    fs.symlinkSync(path.join(root, "outside"), path.join(root, "plat/drv/src/d"));
    const b3 = buildWorkspace(root);
    expect(b3.model.modules["plat.drv"].artifacts.map((x) => x.path)).not.toContain("src/d/secret.c"); // globs do not follow links
    b3.model.modules["plat.drv"].artifacts.push({ role: "source", path: "src/d/secret.c", sha256: "x" }); // as if listed anyway
    let status = 0;
    try { readArtifact(b3, "plat.drv", "src/d/secret.c"); } catch (e) { status = (e as ArtifactError).status; }
    expect(status).toBe(403);
    // listed but deleted since the build: 404, not a crash
    const b4 = buildWorkspace(root);
    fs.rmSync(path.join(root, "plat/drv/src/big.c"));
    let gone = 0;
    try { readArtifact(b4, "plat.drv", "src/big.c"); } catch (e) { gone = (e as ArtifactError).status; }
    expect(gone).toBe(404);
    fs.symlinkSync(path.join(root, "devkit.workspace.yaml"), path.join(root, "plat/drv/src/link.c"));
    expect(buildWorkspace(root).model.modules["plat.drv"].artifacts.map((x) => x.path)).not.toContain("src/link.c");
  });
});

describe("verification key", () => {
  it("ENG-TC-025 key = closure + env identity; a record is stale when either changes, and says why", () => {
    const root = tempCopy();
    let m = buildModel(root).modules["plat.drv"];
    const c = m.closure;
    expect(m.verify[0]).toMatchObject({ env: "host", key: c }); // no identity: the key is the closure (older records stay valid)
    expect(m.verify[0].identity).toBeUndefined();
    write(root, "tools/Dockerfile", "FROM node:22\n");
    edit(root, "devkit.workspace.yaml", "repos:", "envs:\n  host: { image: { file: tools/Dockerfile }, toolchain: gcc-12 }\nrepos:");
    m = buildModel(root).modules["plat.drv"];
    const id = m.verify[0].identity!;
    expect(id).toEqual({ image: "sha256:" + sha256Hex("FROM node:22\n"), toolchain: "gcc-12" });
    expect(m.verify[0].key).toBe(verifyKey(c, id));
    expect(m.verify[0].key).not.toBe(c);
    expect(m.verify[1].identity).toBeUndefined(); // hw:bench has none
    // a passing record with that key is verified; change the image or the toolchain and it goes stale, with the reason
    setTraveler(root, "plat/drv", { module: "plat.drv", records: [
      { env: "host", result: "pass", closure: c, key: m.verify[0].key, identity: id, at: "1", by: "engine", cases: { "DRV-TC-001": "pass" } }] });
    expect(buildModel(root).modules["plat.drv"].verify[0].status).toBe("verified");
    write(root, "tools/Dockerfile", "FROM node:24\n");
    m = buildModel(root).modules["plat.drv"];
    expect(m.verify[0].status).toBe("stale");
    expect(m.verify[0].why).toEqual([expect.stringMatching(/^image: [0-9a-f]{8} -> [0-9a-f]{8}$/)]);
    expect(m.tests.find((t) => t.id === "DRV-TC-001")!.result).toBe("stale");
    // the module's own identity wins per key
    edit(root, "plat/drv/module.yaml", "  - env: host", "  - env: host\n    identity: { toolchain: gcc-13, flags: \"-O2\" }");
    m = buildModel(root).modules["plat.drv"];
    expect(m.verify[0].identity).toMatchObject({ toolchain: "gcc-13", flags: "-O2" });
    expect(m.verify[0].why).toEqual(expect.arrayContaining(["closure changed", "flags added", "toolchain: gcc-12 -> gcc-13"]));
    expect(staleReasons({ env: "host", result: "pass", closure: "X", at: "1", by: "e" }, "X", {})).toEqual([]);
    expect(codes(diagnosticsAfter((r) => edit(r, "devkit.workspace.yaml", "repos:", "envs:\n  host: { image: { file: nope } }\nrepos:")))).toContain("identity-file-missing");
    expect(codes(diagnosticsAfter((r) => edit(r, "devkit.workspace.yaml", "repos:", "envs:\n  host: { image: { file: ../../x } }\nrepos:")))).toContain("identity-outside-workspace");
  });
});

describe("release report", () => {
  it("ENG-TC-026 lists every module in scope with key, action, evidence and the blockers", () => {
    const root = tempCopy();
    const c = buildModel(root).modules["plat.drv"].closure;
    setTraveler(root, "plat/drv", { module: "plat.drv", records: [
      { env: "host", result: "pass", closure: c, at: "2026-12-19T01:00:00Z", by: "engine", summary: "2/2 cases pass", cases: { "DRV-TC-001": "pass", "DRV-TC-002": "pass" } }] });
    const r = buildReport(buildModel(root, { now: NOW }), "R-0.1.0");
    expect(r.release).toMatchObject({ id: "R-0.1.0", status: "locked", repo: null, scopeOk: true });
    expect(r.modules.map((m) => m.id)).toEqual(["plat", "plat.drv", "plat.hal", "plat.port", "prod", "prod.app"]); // workspace release: all
    const drv = r.modules.find((m) => m.id === "plat.drv")!;
    expect(drv.envs.map((e) => [e.env, e.action])).toEqual([["host", "skip"], ["hw:bench", "attest"]]);
    expect(drv.envs[0]).toMatchObject({ key: c, reason: "key unchanged, passing record", record: { by: "engine", summary: "2/2 cases pass" } });
    expect(Object.values(drv.tests).reduce((n, x) => n + x.pass, 0)).toBe(2);
    expect(r.blockers).toEqual(expect.arrayContaining(["WI-0001 is in_progress", "plat.drv is partial", "plat.drv is not approved"]));
    expect(r.ready).toBe(false);
    expect(r.totals).toMatchObject({ skip: 1, attest: 1 });
    const md = renderReport(r);
    expect(md).toMatch(/^# Release report — R-0\.1\.0: First release/);
    expect(md).toContain("**Not ready:");
    expect(md).toContain("| plat.drv | host | skip | key unchanged, passing record |");
    // a repo release covers its repo plus what its items touch
    write(root, "prod/work/releases/R-0.9.0.yaml", "id: R-0.9.0\ntitle: P\nstatus: planning\nitems: [WI-0100]\n");
    write(root, "prod/work/items/WI-0100.yaml", "id: WI-0100\ntitle: X\ntype: chore\nstatus: planned\nrelease: R-0.9.0\ntouches: [plat.hal]\n");
    const p = buildReport(buildModel(root), "R-0.9.0");
    expect(p.modules.map((m) => m.id)).toEqual(["plat.hal", "prod", "prod.app"]);
    expect(p.blockers[0]).toMatch(/still planning/);
    expect(() => buildReport(buildModel(root), "R-9")).toThrow(/unknown release/);
    // test kinds include formal proofs (TST-11); the report counts them as their own type
    edit(root, "plat/drv/testplan.yaml", "    kind: hw", "    kind: formal");
    const f = buildModel(root);
    expect(f.diagnostics.filter((d) => d.code === "schema")).toEqual([]);
    expect(Object.keys(buildReport(f, "R-0.1.0").modules.find((m) => m.id === "plat.drv")!.tests)).toEqual(["unit", "formal"]);
    expect(codes(diagnosticsAfter((x) => edit(x, "plat/drv/testplan.yaml", "    kind: hw", "    kind: proof")))).toContain("schema");
  });
});

describe("entry points, tools, deliverables", () => {
  it("ENG-TC-027 entries: tasks and hooks from the manifest, apis from provides, drawn with their own look", () => {
    const root = tempCopy();
    edit(root, "plat/drv/module.yaml", "default_facet: runtime", `default_facet: runtime
entries:
  - { kind: task, id: poll, title: Poll, period: "100 ms", runs: drv_poll }
  - { kind: hook, id: irq, title: Data ready, trigger: "DRDY pin edge", runs: drv_irq }`);
    const m = buildModel(root);
    const drv = m.modules["plat.drv"];
    expect(drv.entries.map((e) => [e.kind, e.id])).toEqual([["task", "poll"], ["hook", "irq"], ["api", "sensor_api"]]);
    expect(drv.entries[2]).toMatchObject({ interface: "plat.drv#sensor_api" });
    const ov = facet(m, "plat.drv", "overview");
    const n = (id: string) => ov.nodes.find((x) => x.id === id)!;
    expect(n("entry:poll")).toMatchObject({ kind: "task", style: { shape: "pill", icon: "timer" }, tags: ["entry", "task"] });
    expect(n("entry:irq")).toMatchObject({ kind: "hook", style: { shape: "hexagon", icon: "zap" } });
    expect(n("iface:plat.drv#sensor_api")).toMatchObject({ style: { icon: "plug" }, tags: ["provided", "api"] });
    expect(ov.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: "entry:poll", to: "self", kind: "flow", label: "100 ms" }),
      expect.objectContaining({ from: "entry:irq", to: "self", kind: "event", label: "DRDY pin edge" })]));
    expect(m.modules.plat.entries).toEqual([]);
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/drv/module.yaml", "default_facet: runtime", "default_facet: runtime\nentries: [{ kind: hook, id: x }]")))).toContain("schema");
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/drv/module.yaml", "default_facet: runtime", "default_facet: runtime\nentries: [{ kind: task, id: x }, { kind: task, id: x }]")))).toContain("duplicate-entry-id");
    const k = diagnosticsAfter((r) => edit(r, "plat/drv/module.yaml", "kind: driver", "kind: widget"));
    expect(k).toContainEqual(expect.objectContaining({ code: "module-kind-nonstandard", level: "info", module: "plat.drv" }));
    expect(codes(buildModel(MINI).diagnostics)).not.toContain("module-kind-nonstandard");
  });

  it("ENG-TC-031 modules inside the dev kit are origin devkit, the rest content, the root workspace", () => {
    const plain = buildModel(MINI);
    expect(plain.modules.workspace.origin).toBe("workspace");
    expect(Object.values(plain.modules).filter((x) => x.id !== "workspace").every((x) => x.origin === "content")).toBe(true);
    const root = tempCopy();
    edit(root, "devkit.workspace.yaml", "repos:\n", "foundation: kit/foundation\nrepos:\n  - { id: kit, path: kit }\n");
    write(root, "kit/module.yaml", "devkit: 1\nid: kit\ntitle: Kit\nkind: repo\nlayer: foundation\nsummary: The dev kit.\nversion: 0.1.0\n");
    write(root, "kit/foundation/module.yaml", "devkit: 1\nid: kit.foundation\ntitle: Rules\nkind: subsystem\nlayer: foundation\nsummary: Rules.\n");
    const m = buildModel(root);
    expect(m.modules["kit"].origin).toBe("devkit");
    expect(m.modules["kit.foundation"].origin).toBe("devkit");
    expect(m.modules["plat"].origin).toBe("content");
    expect(m.modules.workspace.origin).toBe("workspace");
  });

  it("ENG-TC-028 tools open with their header text; a repo shows what it ships and its records", () => {
    const root = tempCopy();
    write(root, "plat/tools/flash.sh", "#!/bin/sh\n# Flash the board over SWD.\n# Needs openocd.\nset -e\n# not part of it\n");
    write(root, "plat/tools/gen.py", "\"\"\"doc\"\"\"\nprint(1)\n");
    write(root, "plat/DELIVER.md", "# What we ship\n");
    edit(root, "plat/module.yaml", "artifacts:\n  docs: [README.md]", "artifacts:\n  deliverable: [DELIVER.md]\n  docs: [README.md]\n  tools: [tools/*]\nversion: 0.2.0");
    write(root, "plat/drv/dist.txt", "image\n");
    edit(root, "plat/drv/module.yaml", "artifacts:", "artifacts:\n  deliverable: [dist.txt]");
    write(root, "plat/work/releases/R-0.2.0.yaml", "id: R-0.2.0\ntitle: Two\nstatus: planning\nitems: []\n");
    write(root, "plat/work/versions/0.2.0.json", JSON.stringify({ devkit: 1, repo: "plat", version: "0.2.0", at: "2026-12-19T00:00:00Z", modules: { plat: "sha256:" + "0".repeat(64) } }));
    write(root, "plat/work/reports/R-0.2.0.md", "# Release report\n");
    const m = buildModel(root);
    const ov = facet(m, "plat", "overview");
    const tool = ov.nodes.find((x) => x.id === "tool:tools/flash.sh")!;
    expect(tool).toMatchObject({ kind: "tool", group: "tools", source: ["tools/flash.sh"], detail: "Flash the board over SWD.\nNeeds openocd." });
    expect(ov.nodes.find((x) => x.id === "tool:tools/gen.py")!.detail).toBeUndefined();
    expect(toolSummary(path.join(root, "plat"), "tools/flash.sh")).toBe("Flash the board over SWD.\nNeeds openocd.");
    // the same guard as the code view: a link out of the module gives no text
    write(root, "elsewhere/secret.sh", "# the secret\n");
    fs.symlinkSync(path.join(root, "elsewhere/secret.sh"), path.join(root, "plat/tools/link.sh"));
    expect(toolSummary(path.join(root, "plat"), "tools/link.sh")).toBeUndefined();
    fs.mkdirSync(path.join(root, "plat/tools/dir.sh"));
    expect(toolSummary(path.join(root, "plat"), "tools/dir.sh")).toBeUndefined();
    const d = facet(m, "plat", "deliverables");
    expect(d.derived).toBe(true);
    const ids = d.nodes.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["ships", "ship:plat/DELIVER.md", "ship:plat.drv/dist.txt", "records", "rel:R-0.2.0", "ver:0.2.0", "report:R-0.2.0", "approvals", "travelers"]));
    expect(d.nodes.find((x) => x.id === "ship:plat.drv/dist.txt")).toMatchObject({ module: "plat.drv" });
    expect(d.nodes.find((x) => x.id === "report:R-0.2.0")!.data).toMatchObject({ path: "work/reports/R-0.2.0.md" });
    expect(d.edges.map((e) => `${e.from}>${e.to}`)).toEqual(expect.arrayContaining(["rel:R-0.2.0>ver:0.2.0", "rel:R-0.2.0>report:R-0.2.0"]));
    expect(m.modules["plat.drv"].facets.map((f) => f.id)).not.toContain("deliverables"); // repo modules only
    expect(m.modules.workspace.facets.map((f) => f.id)).not.toContain("deliverables");
  });
});

describe("loud schemas and artifacts (WI-0037)", () => {
  it("ENG-TC-029 a broken schema, an unreadable artifact and a role glob out of the module are diagnostics, never silence", () => {
    const root = tempCopy();
    write(root, "foundation/schemas/module.schema.json", "{ broken");
    const d = buildModel(root).diagnostics;
    expect(d).toContainEqual(expect.objectContaining({ code: "schema-unusable", level: "error", message: expect.stringContaining("module.schema.json") }));
    // the bundled copy still checks modules meanwhile
    expect(codes(diagnosticsAfter((r) => { write(r, "foundation/schemas/module.schema.json", "{ broken"); edit(r, "plat/drv/module.yaml", "kind: driver", "kind: driver\nbogus: 1"); }))).toContain("schema");
    // compiled once per set of files
    expect(SchemaValidator.forWorkspace(MINI)).toBe(SchemaValidator.forWorkspace(MINI));
    const root2 = tempCopy();
    write(root2, "plat/drv/src/locked.c", "x");
    fs.chmodSync(path.join(root2, "plat/drv/src/locked.c"), 0o000);
    try {
      const m = buildModel(root2);
      if (process.getuid?.() !== 0) // root can read anything; the check is meaningful for a normal user
        expect(m.diagnostics).toContainEqual(expect.objectContaining({ code: "artifact-unreadable", level: "error", module: "plat.drv" }));
    } finally { fs.chmodSync(path.join(root2, "plat/drv/src/locked.c"), 0o644); }
    expect(codes(diagnosticsAfter((r) => edit(r, "plat/module.yaml", "artifacts:", "artifacts:\n  requirements: [../prod/requirements.yaml]")))).toContain("artifact-outside-module");
  });
});

describe("feedback traceability (WI-0064)", () => {
  it("ENG-TC-033 items name their sources; the model lists the items made from each source", () => {
    const root = tempCopy();
    edit(root, "work/items/WI-0001.yaml", /^id: WI-0001$/m, 'id: WI-0001\nfrom: [{ chat: "director#3" }, { inbox: IN-20261220-ab12 }]');
    edit(root, "work/items/WI-0002.yaml", /^id: WI-0002$/m, 'id: WI-0002\nfrom: [{ chat: "director#3" }, { feedback: FB-20261220-00ff }]');
    const m = buildModel(root);
    expect(m.work.sources).toEqual({
      "chat:director#3": [{ id: "WI-0001", status: m.work.items[0]!.status }, { id: "WI-0002", status: m.work.items[1]!.status }],
      "inbox:IN-20261220-ab12": [{ id: "WI-0001", status: m.work.items[0]!.status }],
      "feedback:FB-20261220-00ff": [{ id: "WI-0002", status: m.work.items[1]!.status }],
    });
    expect(m.diagnostics.filter((d) => d.level === "error")).toEqual([]);
    expect(buildModel(tempCopy()).work.sources).toEqual({});
    for (const bad of ['[{ chat: "director" }]', '[{ inbox: IN-1 }]', '[{ chat: "a#1", inbox: IN-20261220-ab12 }]', '[{ email: x }]', '{ chat: "a#1" }'])
      expect(codes(diagnosticsAfter((r) => edit(r, "work/items/WI-0001.yaml", /^id: WI-0001$/m, `id: WI-0001\nfrom: ${bad}`))), bad).toContain("schema");
  });
});

describe("facet title convention (WI-0067)", () => {
  const title = (r: string, file: string, t: string) => write(r, file, read(r, file).replace(/^title: .*$/m, `title: "${t}"`));
  const warned = (code: string, mutate: (r: string) => void) =>
    diagnosticsAfter(mutate).filter((d) => d.code === code).map((d) => d.message.split(":")[0]);
  it("ENG-TC-034 a title is the viewpoint or `<Viewpoint> · <kind> <name>`; a runtime facet names an entry point of its module", () => {
    const drv = "plat/drv/facets/runtime.facet.yaml";
    expect(codes(buildModel(MINI).diagnostics).filter((c) => c === "facet-title-convention" || c === "runtime-facet-no-entry")).toEqual([]);
    for (const ok of ["Runtime", "runtime", "Runtime · api sensor_api", "Runtime · api sensor_read()", "Runtime · api sensor_read() · retry", "Runtime · api Sensor_Read(int* out)"]) {
      expect(warned("facet-title-convention", (r) => title(r, drv, ok)), ok).toEqual([]);
      expect(warned("runtime-facet-no-entry", (r) => title(r, drv, ok)), ok).toEqual([]);
    }
    for (const bad of ["Read flow", "Overview", "Runtime: api sensor_read()", "Runtime · routine sensor_read()", "Tests · api sensor_read()"])
      expect(warned("facet-title-convention", (r) => title(r, drv, bad)), bad).toEqual(["plat/drv/facets/runtime.facet.yaml"]);
    for (const missing of ["Runtime · api sensor_write()", "Runtime · task sensor_read()"])
      expect(warned("runtime-facet-no-entry", (r) => title(r, drv, missing)), missing).toEqual(["plat/drv/facets/runtime.facet.yaml"]);
    // tasks and hooks match by id, title or runs; a multi-word title matches whole
    const entries = (r: string) => edit(r, "plat/drv/module.yaml", "default_facet: runtime",
      'default_facet: runtime\nentries: [{ kind: task, id: poll, title: Poll loop, period: "1 s", runs: drv_poll }, { kind: hook, id: irq, title: tick ISR, trigger: "1 ms timer" }]');
    for (const ok of ["Runtime · task poll", "Runtime · task Poll loop", "Runtime · task drv_poll()", "Runtime · hook tick ISR", "Runtime · hook irq"])
      expect(warned("runtime-facet-no-entry", (r) => { entries(r); title(r, drv, ok); }), ok).toEqual([]);
    // a runtime facet of a module with no entry point at all, whatever its title; other viewpoints are not checked for entries
    expect(warned("runtime-facet-no-entry", (r) => edit(r, "prod/app/module.yaml", /^entries:[\s\S]*?(?=^artifacts:)/m, ""))).toEqual(["prod/app/facets/main.facet.yaml"]);
    expect(warned("runtime-facet-no-entry", (r) => title(r, "facets/context.facet.yaml", "Overview · api nothing"))).toEqual([]);
    expect(warned("facet-title-convention", (r) => title(r, "facets/context.facet.yaml", "System context"))).toEqual(["facets/context.facet.yaml"]);
  });
});

describe("docs tree (DOC-14, WI-0069)", () => {
  it("ENG-TC-035 merges the workspace and repo trees, unplaced docs in Unsorted; bad entries warn", () => {
    const root = tempCopy();
    const hash = buildModel(root).modules.plat.hash;
    write(root, "plat/drv/drv.md", "# Sensor driver\n\nText.\n");
    write(root, "plat/guide.md", "# Bring-up guide\n\nSteps.\n");
    write(root, "prod/p.md", "# P\n");
    write(root, "plat/docs.tree.yaml", [
      "devkit: 1", "title: Platform docs", "items:",
      "  - group: Bring-up", "    items:", "      - { doc: guide.md }", "      - { doc: drv/drv.md, title: Driver }", "      - { doc: ../prod/p.md }",
      "  - group: Bring-up", "  - { repo: prod }", "  - { doc: guide.md }", ""].join("\n"));
    write(root, "docs.tree.yaml", [
      "devkit: 1", "items:",
      "  - group: Development", "    id: dev", "    items:", "      - group: Test", "        items:", "          - { doc: plat/drv/test/README.md }",
      "      - { repo: plat }", "  - { doc: nope.md }", "  - { repo: ghost }", ""].join("\n"));
    const m = buildModel(root);
    expect(m.docs).toEqual([
      { kind: "group", id: "dev", title: "Development", tree: "workspace", children: [
        { kind: "group", id: "test", title: "Test", tree: "workspace", children: [
          { kind: "doc", path: "plat/drv/test/README.md", title: expect.any(String), module: "plat.drv", tree: "workspace", markdown: expect.any(String) }] },
        { kind: "group", id: "", title: "Platform docs", tree: "plat", children: [
          { kind: "group", id: "bring-up", title: "Bring-up", tree: "plat", children: [
            { kind: "doc", path: "plat/guide.md", title: "Bring-up guide", module: "plat", tree: "plat", markdown: "# Bring-up guide\n\nSteps." },
            { kind: "doc", path: "plat/drv/drv.md", title: "Driver", module: "plat.drv", tree: "plat" }] }, // the module's doc: its text is the readme
          { kind: "group", id: "bring-up-2", title: "Bring-up", tree: "plat", children: [] }] }] },
      { kind: "group", id: "", title: "Mini product", tree: "prod", children: [] }, // not placed: after the workspace tree
      { kind: "group", id: "unsorted", title: "Unsorted", tree: null, children: [
        { kind: "doc", path: "plat/README.md", title: expect.any(String), module: "plat", tree: null }] },
    ]);
    const warned = m.diagnostics.filter((d) => d.code.startsWith("docs-tree")).map((d) => `${d.code} ${d.message}`);
    expect(warned).toEqual(expect.arrayContaining([
      expect.stringMatching(/^docs-tree-missing docs.tree.yaml: doc 'nope.md' file not found/),
      expect.stringMatching(/^docs-tree-missing plat\/docs.tree.yaml: doc '..\/prod\/p.md' points outside/),
      expect.stringMatching(/^docs-tree-repo docs.tree.yaml: no repo 'ghost'/),
      expect.stringMatching(/^docs-tree-repo plat\/docs.tree.yaml: only the workspace tree places repos/),
      expect.stringMatching(/^docs-tree-duplicate plat\/docs.tree.yaml: doc 'guide.md' is placed twice/),
    ]));
    expect(warned).toHaveLength(5);
    expect(m.modules.plat.hash).toBe(hash); // the tree is structure, never hashed
    write(root, "docs.tree.yaml", "devkit: 1\nitems:\n  - { group: X, bogus: 1 }\n");
    expect(codes(buildModel(root).diagnostics)).toContain("schema");
  });
});

describe("rule settings (LAY-13, DOC-13, WI-0070)", () => {
  const settings = (r: string, file: string, yaml: string) => edit(r, file, /^artifacts:/m, `settings: ${yaml}\nartifacts:`);
  it("ENG-TC-036 dev kit defaults, nearest module override wins, origin shown; unknown keys and values warn", () => {
    const m0 = buildModel(MINI);
    const d = m0.modules["plat.drv"].settings.doc_depth;
    expect(d).toMatchObject({ value: "standard", from: null });
    expect(d.file).toMatch(/schemas\/settings\.yaml$/); // the bundled copy: the mini workspace has no foundation
    expect(Object.keys(m0.modules.workspace.settings).sort()).toEqual(["coding_standard", "diagram_style", "doc_depth", "naming", "test_depth"]);
    const root = tempCopy();
    settings(root, "plat/module.yaml", "{ doc_depth: line, naming: snake, colour: red }");
    settings(root, "plat/drv/module.yaml", "{ doc_depth: section, test_depth: deep }");
    const m = buildModel(root);
    expect(m.modules["plat.drv"].settings.doc_depth).toEqual({ value: "section", from: "plat.drv", file: "plat/drv/module.yaml" });
    expect(m.modules["plat.drv"].settings.naming).toEqual({ value: "snake", from: "plat", file: "plat/module.yaml" });
    expect(m.modules["plat.drv"].settings.test_depth).toMatchObject({ value: "standard", from: null }); // an invalid value never overrides
    expect(m.modules["plat.hal"].settings.doc_depth).toEqual({ value: "line", from: "plat", file: "plat/module.yaml" });
    expect(m.modules["prod.app"].settings.doc_depth).toMatchObject({ value: "standard", from: null });
    expect(m.modules.plat.settings.colour).toBeUndefined();
    const w = m.diagnostics.filter((x) => x.code.startsWith("setting-")).map((x) => `${x.code} ${x.module}`);
    expect(w.sort()).toEqual(["setting-invalid plat.drv", "setting-unknown plat"]);
    // the workspace's foundation holds the defaults when it has them; a bad file is a schema error
    write(root, "foundation/settings.yaml", "devkit: 1\nsettings:\n  doc_depth: { default: none, values: [none, line], summary: x }\n");
    const m2 = buildModel(root);
    expect(m2.modules.prod.settings).toEqual({ doc_depth: { value: "none", from: null, file: "foundation/settings.yaml" } });
    expect(codes(m2.diagnostics).filter((c) => c === "setting-invalid")).toHaveLength(1); // plat.drv: section is not in this list
    write(root, "foundation/settings.yaml", "devkit: 1\nsettings:\n  doc_depth: { default: none }\n");
    expect(codes(buildModel(root).diagnostics)).toContain("schema");
    // the bundled copy is the dev kit's own file when the engine sits in its workspace
    const own = path.resolve(ENGINE_DIR, "..", "foundation", "settings.yaml");
    if (fs.existsSync(own)) expect(fs.readFileSync(own, "utf8")).toBe(fs.readFileSync(path.join(BUNDLED_SCHEMA_DIR, "settings.yaml"), "utf8"));
  });

  it("ENG-TC-037 doc depth: one info per facet naming blocks deeper or shallower than the setting", () => {
    expect([docDepth(undefined), docDepth(" "), docDepth("One line,\nwrapped."), docDepth("One.\n\nTwo."), docDepth("- a\n- b"), docDepth("Text\n| a |")])
      .toEqual(["none", "none", "line", "section", "section", "section"]);
    expect(["module", "interface", "decision", "step", "start"].map((k) => wantedDepth("standard", k))).toEqual(["section", "section", "section", "line", "line"]);
    expect(wantedDepth("line", "module")).toBe("line");
    const info = (mutate: (r: string) => void) =>
      diagnosticsAfter(mutate).filter((x) => x.code === "doc-depth").map((x) => x.message);
    const std = info(() => {}).filter((x) => x.startsWith("plat/drv/"));
    expect(std).toHaveLength(1);
    expect(std[0]).toContain("set by the dev kit");
    expect(std[0]).toContain("start none (shallower than line)");
    expect(std[0]).toContain("ok none (shallower than section)");
    expect(std[0]).not.toContain("cmd "); // a step with one line: as wanted
    expect(std[0]).not.toContain("grp"); // groups have no doc
    const none = info((r) => settings(r, "plat/drv/module.yaml", "{ doc_depth: none }")).filter((x) => x.startsWith("plat/drv/"));
    expect(none).toEqual([expect.stringContaining("1 block doc off doc depth 'none' set by plat.drv (DOC-13)")]);
    expect(none[0]).toContain("cmd line (deeper than none)");
  });
});

describe("composition views (DIA-22, WI-0073)", () => {
  it("ENG-TC-038 an overview or system facet with start, decision or end nodes warns; the workspace file may declare entries", () => {
    const warned = (mutate: (r: string) => void) =>
      diagnosticsAfter(mutate).filter((x) => x.code === "composition-has-control-flow").map((x) => x.message);
    expect(warned(() => {})).toEqual([]); // the runtime facet of plat.drv holds start, decision, end: allowed there
    const flow = warned((r) => edit(r, "facets/context.facet.yaml", "edges:", "  - { id: go, kind: start, label: Go }\n  - { id: q, kind: decision, label: Q? }\nedges:"));
    expect(flow).toEqual([expect.stringMatching(/^facets\/context\.facet\.yaml: .*go \(start\), q \(decision\)/)]);
    expect(warned((r) => { edit(r, "facets/context.facet.yaml", "viewpoint: overview", "viewpoint: system"); edit(r, "facets/context.facet.yaml", "title: Overview", "title: System"); edit(r, "facets/context.facet.yaml", "edges:", "  - { id: x, kind: end, label: X }\nedges:"); }))
      .toHaveLength(1);
    // the root module's entry points come from the workspace file (MOD-12)
    const root = tempCopy();
    fs.appendFileSync(path.join(root, "devkit.workspace.yaml"), "entries:\n  - { kind: hook, id: cmd, title: devkit command, trigger: a person asks }\n");
    write(root, "facets/run.facet.yaml", "devkit: 1\nid: run\nviewpoint: runtime\ntitle: Runtime · hook devkit command\nnodes:\n  - { id: a, kind: actor, label: A }\nedges: []\n");
    const m = buildModel(root);
    expect(m.modules.workspace.entries).toEqual([{ kind: "hook", id: "cmd", title: "devkit command", trigger: "a person asks" }]);
    expect(codes(m.diagnostics).filter((c) => c === "runtime-facet-no-entry" || c === "schema")).toEqual([]);
  });
});
