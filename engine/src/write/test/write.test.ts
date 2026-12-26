import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { describe, expect, it } from "vitest";
import { edit, read, tempCopy, write } from "../../../test/helpers.ts";
import { buildModel, buildWorkspace } from "../../core/model.ts";
import type { TravelerFile } from "../../core/types.ts";
import { approve, revoke } from "../approve.ts";
import { approverFile, checkPasscode, hasPasscode, setPasscode } from "../passcode.ts";
import { diffSinceApproval } from "../diff.ts";
import { upsertFacet } from "../facetfile.ts";
import { CHAT_KEEP, chatAttachment, listChats, postChat, readChat } from "../chat.ts";
import { lockFile, safeRemove, safeWrite, withWriteLock, WriteError } from "../files.ts";
import { OUTPUT_KEEP } from "../verify.ts";
import { spawn } from "node:child_process";
import { ENGINE_DIR } from "../../../test/helpers.ts";
import { lockFor, writeLock } from "../lock.ts";
import { attest, parseCases, verifyModule } from "../verify.ts";
import { askWork, postThread, setItemSources } from "../workfile.ts";
import { recordVersion } from "../version.ts";
import { inlineModel, writeSite } from "../site.ts";
import { checkCloneUrl, idFromUrl, importRepo } from "../importrepo.ts";
import { AGENT_STALE_MS, beatAgent, logAgent, agentsFeed, listAgents, postAgent } from "../agents.ts";
import { makeGitRepo } from "../../../test/helpers.ts";
import { addFeedback, resolveFeedback } from "../feedback.ts";
import { discardDraft, fileDraftWork, putDraft } from "../drafts.ts";
import { addInbox, fileInbox, inboxDir, listInbox } from "../inbox.ts";
import { attention, ATTENTION_FORMULA } from "../attention.ts";
import { autopilotFile, autopilotState, writeAutopilotState } from "../autopilot.ts";
import { markSeen, reviewBacklog } from "../backlog.ts";
import { rateFor, usage } from "../usage.ts";
import { editDocsTree } from "../doctree.ts";
import { commitRecords, initRecords, migrateRecords, recordsDir, RECORDS_BRANCH } from "../records.ts";
import { execFileSync } from "node:child_process";
import { checksDir, checksFeed, finishChecks, listChecks, requestChecks } from "../checks.ts";
import { anthropicKey, removeAnthropicKey, secretsFile, secretsStatus, setAnthropicKey } from "../secrets.ts";

const traveler = (root: string, dir: string): TravelerFile => JSON.parse(read(root, `${dir}/traveler.json`));

describe("verify", () => {
  it("ENG-TC-101 runs the env in the module dir, records per-case results bound to the closure", async () => {
    const root = tempCopy();
    const b = buildWorkspace(root);
    const out = await verifyModule(b, "plat.drv");
    expect(out.map((o) => [o.env, o.outcome])).toEqual([["host", "pass"], ["hw:bench", "manual"]]);
    const t = traveler(root, "plat/drv");
    expect(t.records).toHaveLength(1);
    expect(t.records![0]).toMatchObject({
      env: "host", result: "pass", by: "engine", closure: b.model.modules["plat.drv"].closure,
      cases: { "DRV-TC-001": "pass", "DRV-TC-002": "pass" }, summary: "2/2 cases pass",
    });
    const v = buildModel(root).modules["plat.drv"];
    expect(v.verify[0].status).toBe("verified");
    expect(v.status).toBe("partial");
    expect(v.tests.map((x) => x.result)).toEqual(["pass", "pass", "not-run"]);
  });

  it("ENG-TC-127 a run that reports no cases is recorded as fail, not pass", async () => {
    const root = tempCopy();
    edit(root, "plat/drv/module.yaml", "run: node test/run.mjs", "run: node -e 0");
    const out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0]).toMatchObject({ outcome: "fail", exitCode: 0 });
    expect(out[0]!.summary).toMatch(/no cases reported/);
  });

  it("ENG-TC-101 a FAIL line or a non-zero exit makes the record fail", async () => {
    const root = tempCopy();
    write(root, "plat/drv/test/FAIL", "");
    let out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0]).toMatchObject({ outcome: "fail", cases: { "DRV-TC-001": "pass", "DRV-TC-002": "fail" } });
    expect(buildModel(root).modules["plat.drv"]).toMatchObject({ status: "failed" });
    fs.rmSync(path.join(root, "plat/drv/test/FAIL"));
    edit(root, "plat/drv/module.yaml", "run: node test/run.mjs", "run: node test/run.mjs && exit 3");
    out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0]).toMatchObject({ outcome: "fail", exitCode: 3 });
    expect(parseCases("x\nDEVKIT-TC A PASS\n  DEVKIT-TC B FAIL extra\nDEVKIT-TC A FAIL\nDEVKIT-TC C pass")).toEqual({ A: "fail", B: "fail" });
  });

  it("ENG-TC-102 no-retest: an unchanged env is skipped; --force or a change reruns it", async () => {
    const root = tempCopy();
    await verifyModule(buildWorkspace(root), "plat.drv");
    const second = await verifyModule(buildWorkspace(root), "plat.drv");
    expect(second[0]).toMatchObject({ env: "host", outcome: "skipped", reason: "unchanged" });
    expect(traveler(root, "plat/drv").records).toHaveLength(1);
    const forced = await verifyModule(buildWorkspace(root), "plat.drv", { force: true });
    expect(forced[0].outcome).toBe("pass");
    edit(root, "plat/hal/i2c.h", "bus", "bus2");          // dependency change => stale => rerun
    expect(buildModel(root).modules["plat.drv"].verify[0].status).toBe("stale");
    const third = await verifyModule(buildWorkspace(root), "plat.drv");
    expect(third[0].outcome).toBe("pass");
    expect(traveler(root, "plat/drv").records).toHaveLength(3);
  });

  it("ENG-TC-107 attests a manual env; a record without cases applies to that env's tests", () => {
    const root = tempCopy();
    attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "bench-runner", result: "pass", summary: "bench ok" });
    const v = buildModel(root).modules["plat.drv"];
    expect(v.verify[1]).toMatchObject({ env: "hw:bench", status: "verified", record: { by: "agent:bench-runner", summary: "bench ok" } });
    expect(v.tests.find((t) => t.id === "DRV-TC-003")!.result).toBe("pass");
    expect(() => attest(buildWorkspace(root), "plat.drv", "nope", { by: "x", result: "pass" })).toThrow(WriteError);
    expect(() => attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "", result: "pass" })).toThrow(/by/);
  });

  it("ENG-TC-135 an attestation is agent-attested; a name claiming a human is refused", () => {
    const root = tempCopy();
    expect(attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "agent:fw", result: "pass" }).by).toBe("agent:fw");
    expect(attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "dev", result: "pass" }).by).toBe("agent:dev");
    for (const by of ["human", "human:dev", "Owner", " HUMAN:x"])
      expect(() => attest(buildWorkspace(root), "plat.drv", "hw:bench", { by, result: "pass" })).toThrow(/claims a human/);
  });
});

describe("approve", () => {
  it("ENG-TC-103 approves a module, a node, or all nodes; a later edit shows as changed", () => {
    const root = tempCopy();
    approve(buildWorkspace(root), "plat.drv", { by: "human:dev" });
    approve(buildWorkspace(root), "plat.drv", { scope: "runtime#cmd", by: "human:dev" });
    let m = buildModel(root).modules["plat.drv"];
    expect(m.approved).toBe(true);
    const review = () => Object.fromEntries(buildModel(root).modules["plat.drv"].facets[0].nodes.map((n) => [n.id, n.review]));
    expect(review()).toMatchObject({ cmd: "approved", start: "new" });
    approve(buildWorkspace(root), "plat.drv", { scope: "all-nodes", by: "human:dev" });
    expect(Object.values(review()).every((r) => r === "approved")).toBe(true);
    const marks = JSON.parse(read(root, ".devkit/reviews.json")).modules["plat.drv"] as { scope: string }[];
    expect(marks.filter((a) => a.scope === "facet:runtime#cmd")).toHaveLength(1); // replaced, not duplicated
    expect(fs.existsSync(path.join(root, "plat/drv/traveler.json"))).toBe(false); // marking never writes into the module folder
    edit(root, "plat/drv/facets/runtime.facet.yaml", "label: Send command", "label: Send cmd");
    expect(review()).toMatchObject({ cmd: "changed", start: "approved" });
    m = buildModel(root).modules["plat.drv"];
    expect(m.approved).toBe(false);
    expect(() => approve(buildWorkspace(root), "plat.drv", { scope: "overview#self", by: "h" })).toThrow(/derived/);
    // since the last module approval: only what changed is listed, and it can be diffed
    expect(buildModel(root).modules["plat.hal"].sinceApproval).toBeNull(); // never approved
    expect(m.sinceApproval).toMatchObject({ by: "human:dev", changed: [{ path: "facets/runtime.facet.yaml", change: "modified" }] });
    const d = diffSinceApproval(buildWorkspace(root), "plat.drv", "facets/runtime.facet.yaml");
    expect(d.change).toBe("modified");
    expect(d.patch).toMatch(/^-.*Send command/m);
    expect(d.patch).toMatch(/^\+.*Send cmd/m);
    write(root, "plat/drv/src/extra.c", "int extra;\n");
    expect(buildModel(root).modules["plat.drv"].sinceApproval!.changed.map((c) => `${c.change} ${c.path}`)).toEqual(["modified facets/runtime.facet.yaml", "added src/extra.c"]);
    approve(buildWorkspace(root), "plat.drv", { by: "human:dev" });
    expect(buildModel(root).modules["plat.drv"].sinceApproval!.changed).toEqual([]);
    expect(() => approve(buildWorkspace(root), "plat.drv", { by: "" })).toThrow(/by/);
  });

  it("ENG-TC-134 revokes a module, a block or all blocks; nothing to revoke is an error", () => {
    const root = tempCopy();
    const review = () => Object.fromEntries(buildModel(root).modules["plat.drv"].facets[0].nodes.map((n) => [n.id, n.review]));
    approve(buildWorkspace(root), "plat.drv", { by: "human:owner" });
    approve(buildWorkspace(root), "plat.drv", { scope: "all-nodes", by: "human:owner" });
    expect(revoke(buildWorkspace(root), "plat.drv", { scope: "runtime#cmd" }).map((a) => a.scope)).toEqual(["facet:runtime#cmd"]);
    expect(review()).toMatchObject({ cmd: "new", start: "approved" });
    expect(() => revoke(buildWorkspace(root), "plat.drv", { scope: "facet:runtime#cmd" })).toThrow(/no approval/);
    expect(revoke(buildWorkspace(root), "plat.drv", { scope: "module" })).toHaveLength(1);
    expect(buildModel(root).modules["plat.drv"].approved).toBe(false);
    expect(revoke(buildWorkspace(root), "plat.drv", { scope: "all-nodes" }).length).toBeGreaterThan(0);
    expect(Object.values(review()).every((r) => r === "new")).toBe(true);
    expect(() => revoke(buildWorkspace(root), "plat.drv", { scope: "all-nodes" })).toThrow(/no approval/);
    expect(() => revoke(buildWorkspace(root), "nope", {})).toThrow(/unknown module/);
  });
});

describe("approver passcode", () => {
  it("ENG-TC-133 stores only a salted scrypt hash, once; checks it in constant time", async () => {
    const root = tempCopy();
    expect(hasPasscode(root)).toBe(false);
    expect(await checkPasscode(root, "anything-long")).toBe(false);
    await expect(setPasscode(root, "short", "short")).rejects.toThrow(/at least 8/);
    await expect(setPasscode(root, "correct horse", "correct h0rse")).rejects.toThrow(/do not match/);
    await setPasscode(root, "correct horse", "correct horse");
    expect(hasPasscode(root)).toBe(true);
    const file = approverFile(root);
    const text = fs.readFileSync(file, "utf8");
    expect(text).not.toContain("correct horse");
    expect(JSON.parse(text)).toMatchObject({ devkit: 1, kdf: "scrypt" });
    expect(fs.statSync(file).mode & 0o077).toBe(0); // owner only
    expect(await checkPasscode(root, "correct horse")).toBe(true);
    expect(await checkPasscode(root, "correct horsE")).toBe(false);
    await expect(setPasscode(root, "another one!", "another one!")).rejects.toThrow(/already set/);
    // same passcode, other workspace: a different salt, so a different hash
    const other = tempCopy();
    await setPasscode(other, "correct horse", "correct horse");
    expect(JSON.parse(fs.readFileSync(approverFile(other), "utf8")).hash).not.toBe(JSON.parse(text).hash);
  });
});

describe("facet files", () => {
  it("ENG-TC-104 upserts a validated facet (and layout); engine fields are stripped", () => {
    const root = tempCopy();
    const b = buildWorkspace(root);
    const view = b.model.modules["plat.drv"].facets[0];
    const body = { ...view, title: "Read flow v2", layout: { start: { x: 10.4, y: 20 }, ghost: { x: 1, y: 1 } } };
    upsertFacet(b, "plat.drv", "runtime", body);
    const y = YAML.parse(read(root, "plat/drv/facets/runtime.facet.yaml"));
    expect(y.title).toBe("Read flow v2");
    expect(y.nodes[0]).toEqual({ id: "grp", kind: "group", label: "Measurement" });
    expect(y.edges[0]).toEqual({ from: "start", to: "cmd", kind: "flow" });
    expect(JSON.parse(read(root, "plat/drv/facets/runtime.layout.json"))).toEqual({ nodes: { start: { x: 10, y: 20 } } });
    const m = buildModel(root);
    expect(m.diagnostics.filter((d) => d.level === "error")).toEqual([]);
    expect(m.modules["plat.drv"].facets[0].nodes.find((n) => n.id === "icd")!.review).toBe("new");

    upsertFacet(buildWorkspace(root), "prod.app", "boot", { viewpoint: "runtime", title: "Boot", nodes: [{ id: "a", kind: "start", label: "A" }] });
    expect(fs.existsSync(path.join(root, "prod/app/facets/boot.facet.yaml"))).toBe(true);
    const bad = (body: unknown) => () => upsertFacet(buildWorkspace(root), "prod.app", "bad", body);
    expect(bad({ viewpoint: "runtime", title: "x", nodes: [{ id: "a", kind: "step", label: "A" }], edges: [{ from: "a", to: "z", kind: "flow" }] })).toThrow(/missing node/);
    expect(bad({ viewpoint: "runtime", title: "x", nodes: [{ id: "a", kind: "step" }] })).toThrow(/invalid facet/);
    expect(bad({ id: "other", viewpoint: "runtime", title: "x", nodes: [] })).toThrow(/does not match/);
    expect(fs.existsSync(path.join(root, "prod/app/facets/bad.facet.yaml"))).toBe(false);
    expect(() => upsertFacet(buildWorkspace(root), "prod.app", "../../escape", {})).toThrow(/bad facet id/);
  });
});

describe("work files", () => {
  it("ENG-TC-105 appends thread entries, answers close questions, comments survive", () => {
    const root = tempCopy();
    const now = new Date("2026-12-18T12:00:00Z");
    postThread(buildWorkspace(root), "WI-0001", { from: "agent:worker", kind: "note", text: "Started.", now });
    const ans = postThread(buildWorkspace(root), "WI-0001", { from: "human", kind: "answer", text: "Yes, 0x31.", now });
    expect(ans.answers).toBe(1);
    const q = postThread(buildWorkspace(root), "WI-0002", { from: "agent:worker", kind: "question", text: "Which bench?", now });
    expect(q.open).toBe(true);
    const text = read(root, "work/items/WI-0001.yaml");
    expect(text).toContain("# the focused conversation");
    const item = buildModel(root).work.items.find((i) => i.id === "WI-0001")!;
    expect(item.thread!.map((e) => [e.kind, e.open])).toEqual([["note", undefined], ["question", false], ["note", undefined], ["answer", undefined]]);
    expect(item.thread![3]).toMatchObject({ at: "2026-12-18T12:00:00.000Z", from: "human", text: "Yes, 0x31.", answers: 1 });
    expect(buildModel(root).work.items.find((i) => i.id === "WI-0002")!.thread).toHaveLength(1);
    expect(() => postThread(buildWorkspace(root), "WI-0001", { from: "x", kind: "answer", text: "t", answers: 0 })).toThrow(/not a question/);
    expect(() => postThread(buildWorkspace(root), "WI-9", { from: "x", kind: "note", text: "t" })).toThrow(/unknown/);
    expect(buildModel(root).diagnostics.filter((d) => d.level === "error")).toEqual([]);
  });
});

describe("locks and write safety", () => {
  it("ENG-TC-106 writes module.lock.json matching the model; idempotent; refuses writes outside", () => {
    const root = tempCopy();
    edit(root, "plat/drv/src/drv.c", "2150", "2151");
    let b = buildWorkspace(root);
    expect(b.model.diagnostics.some((d) => d.code === "lock-out-of-date")).toBe(true);
    expect(writeLock(b, "plat.drv")).toBe(true);
    b = buildWorkspace(root);
    const stale = b.model.diagnostics.filter((d) => d.code === "lock-out-of-date").map((d) => d.module);
    expect(stale).toEqual(["prod.app"]); // its closure (recorded in its own lock) changed too
    expect(writeLock(b, "plat.drv")).toBe(false);
    expect(JSON.parse(read(root, "plat/drv/module.lock.json"))).toEqual(lockFor(b, "plat.drv"));
    expect(() => safeWrite(path.join(root, "plat/drv"), path.join(root, "plat/x.txt"), "x")).toThrow(WriteError);
    expect(() => lockFor(b, "workspace")).toThrow(WriteError);
  });
});

describe("feedback and drafts", () => {
  it("ENG-TC-109 feedback goes to <module>/feedback.yaml; resolving needs a note", () => {
    const root = tempCopy();
    const item = addFeedback(buildWorkspace(root), { module: "plat.drv", facet: "runtime", block: "cmd", text: "Retry once", now: new Date("2026-12-19T10:00:00Z") });
    expect(item).toMatchObject({ by: "human", status: "open", facet: "runtime", block: "cmd" });
    expect(item.id).toMatch(/^FB-20261219-[0-9a-f]{4}$/);
    const file = YAML.parse(read(root, "plat/drv/feedback.yaml"));
    expect(file).toMatchObject({ devkit: 1, module: "plat.drv", items: [{ id: item.id, text: "Retry once" }] });
    expect(() => addFeedback(buildWorkspace(root), { module: "plat.drv", facet: "runtime", block: "nope", text: "x" })).toThrow(WriteError);
    expect(() => addFeedback(buildWorkspace(root), { module: "nope", text: "x" })).toThrow(WriteError);
    expect(() => resolveFeedback(buildWorkspace(root), { module: "plat.drv", id: item.id, resolution: " " })).toThrow(WriteError);
    expect(resolveFeedback(buildWorkspace(root), { module: "plat.drv", id: item.id, resolution: "Retry added", by: "agent" })).toMatchObject({ status: "resolved", resolved_by: "agent" });
    expect(buildModel(root).feedback[0]).toMatchObject({ status: "resolved", resolution: "Retry added" });
  });
  it("ENG-TC-110 drafts are written beside authored facets only; empty or discarded drafts are deleted", () => {
    const root = tempCopy();
    const draftPath = path.join(root, "plat/drv/facets/runtime.draft.yaml");
    const d = putDraft(buildWorkspace(root), "plat.drv", "runtime", { nodes: [{ op: "edit", id: "cmd", label: "Send measure command" }] });
    expect(d).toMatchObject({ facet: "runtime", by: "human" });
    expect(fs.existsSync(draftPath)).toBe(true);
    expect(read(root, "plat/drv/facets/runtime.facet.yaml")).toContain("label: Send command"); // the facet itself is untouched
    expect(() => putDraft(buildWorkspace(root), "plat.drv", "overview", { nodes: [{ op: "add", id: "x" }] })).toThrow(WriteError);
    expect(() => putDraft(buildWorkspace(root), "plat.drv", "runtime", { nodes: [{ op: "bogus", id: "x" }] })).toThrow(WriteError);
    expect(putDraft(buildWorkspace(root), "plat.drv", "runtime", { nodes: [] })).toBeNull();
    expect(fs.existsSync(draftPath)).toBe(false);
    putDraft(buildWorkspace(root), "plat.drv", "runtime", { edges: [{ op: "remove", id: "e1" }] });
    expect(discardDraft(buildWorkspace(root), "plat.drv", "runtime")).toBe(true);
    expect(discardDraft(buildWorkspace(root), "plat.drv", "runtime")).toBe(false);
  });
});

describe("repo versions", () => {
  it("ENG-TC-111 set, bump and manifest with every module hash of the repo", () => {
    const root = tempCopy();
    edit(root, "plat/module.yaml", "kind: repo", "# the platform repo\nkind: repo");
    const now = new Date("2026-12-19T18:00:00Z");
    expect(() => recordVersion(buildWorkspace(root), "plat", { bump: "patch" })).toThrow(/no version yet/);
    expect(recordVersion(buildWorkspace(root), "plat", { set: "0.4.0" }, { by: "human:dev", now }))
      .toEqual({ repo: "plat", version: "0.4.0", manifest: "plat/work/versions/0.4.0.json" });
    const text = read(root, "plat/module.yaml");
    expect(text).toContain("# the platform repo");
    expect(text).toContain("kind: repo\nversion: 0.4.0\nlayer: platform"); // placed after kind:, layout kept
    const man = JSON.parse(read(root, "plat/work/versions/0.4.0.json"));
    const m = buildModel(root);
    expect(man).toEqual({ devkit: 1, repo: "plat", version: "0.4.0", at: "2026-12-19T18:00:00.000Z", by: "human:dev",
      modules: { plat: m.modules.plat.hash, "plat.drv": m.modules["plat.drv"].hash, "plat.hal": m.modules["plat.hal"].hash, "plat.port": m.modules["plat.port"].hash } });
    expect(m.workspace.repos[0]).toMatchObject({ version: "0.4.0", versions: ["0.4.0"] });
    expect(recordVersion(buildWorkspace(root), "plat", { bump: "minor" })).toMatchObject({ previous: "0.4.0", version: "0.5.0" });
    expect(JSON.parse(read(root, "plat/work/versions/0.5.0.json")).previous).toBe("0.4.0");
    expect(recordVersion(buildWorkspace(root), "plat", { bump: "patch" }).version).toBe("0.5.1");
    expect(recordVersion(buildWorkspace(root), "plat", { bump: "major" }).version).toBe("1.0.0");
    expect(recordVersion(buildWorkspace(root), "plat", { set: "1.0.0" }).version).toBe("1.0.0"); // re-record is allowed
    write(root, "plat/work/versions/1.0.1.json", "{}");
    expect(() => recordVersion(buildWorkspace(root), "plat", { bump: "patch" })).toThrow(/already exists/);
    expect(() => recordVersion(buildWorkspace(root), "plat", { set: "1.2" })).toThrow(WriteError);
    expect(() => recordVersion(buildWorkspace(root), "plat", { bump: "huge" as "patch" })).toThrow(/patch, minor or major/);
    expect(() => recordVersion(buildWorkspace(root), "nope", { set: "1.0.0" })).toThrow(/unknown repo/);
    recordVersion(buildWorkspace(root), "plat", { set: "65535.0.0" });
    expect(() => recordVersion(buildWorkspace(root), "plat", { bump: "major" })).toThrow(/65535/);
    fs.rmSync(path.join(root, "plat/work/versions/1.0.1.json"));
    expect(buildModel(root).diagnostics.filter((d) => d.level === "error")).toEqual([]);
  });
});

describe("work in its repo", () => {
  it("ENG-TC-112 a thread post goes to the work dir the item lives in", () => {
    const root = tempCopy();
    write(root, "plat/work/items/WI-0100.yaml", "id: WI-0100\ntitle: Repo item\ntype: chore\nstatus: planned\n");
    postThread(buildWorkspace(root), "WI-0100", { from: "agent:worker", kind: "note", text: "In the repo." });
    postThread(buildWorkspace(root), "WI-0002", { from: "agent:worker", kind: "note", text: "In the workspace." });
    expect(read(root, "plat/work/items/WI-0100.yaml")).toContain("In the repo.");
    expect(read(root, "work/items/WI-0002.yaml")).toContain("In the workspace.");
    expect(fs.existsSync(path.join(root, "work/items/WI-0100.yaml"))).toBe(false);
  });
  it("ENG-TC-113 inbox entries go to <records dir>/inbox with images beside them; filing needs items or a note; never hashed", () => {
    const root = tempCopy();
    const hashes = () => JSON.stringify(Object.values(buildModel(root).modules).map((m) => m.hash));
    const before = hashes();
    const png = "data:image/png;base64," + Buffer.from("\x89PNG\r\n\x1a\nfake").toString("base64");
    const e = addInbox(buildWorkspace(root), {
      text: "These two blocks should be one", url: "#plat-drv--runtime", now: new Date("2026-12-19T10:00:00Z"),
      targets: [{ kind: "block", module: "plat.drv", facet: "runtime", block: "cmd", label: "Send command" }, { kind: "weird", selector: "header > button", bogus: 1 }],
      images: [{ data: png }],
    });
    expect(e.id).toMatch(/^IN-20261219-[0-9a-f]{4}$/);
    expect(e).toMatchObject({ status: "new", by: "human", images: [`${e.id}-1.png`] });
    expect(e.targets[1]).toEqual({ kind: "element", selector: "header > button" });
    const dir = inboxDir(buildWorkspace(root));
    expect(fs.existsSync(path.join(dir, `${e.id}.yaml`)) && fs.existsSync(path.join(dir, `${e.id}-1.png`))).toBe(true);
    expect(listInbox(buildWorkspace(root), "new").map((x) => x.id)).toEqual([e.id]);
    expect(hashes()).toBe(before);
    expect(() => addInbox(buildWorkspace(root), { text: " " })).toThrow(WriteError);
    expect(() => addInbox(buildWorkspace(root), { text: "x", images: [{ type: "text/html", data: "PGI+" }] })).toThrow(WriteError);
    expect(() => fileInbox(buildWorkspace(root), { id: e.id })).toThrow(WriteError);
    expect(() => fileInbox(buildWorkspace(root), { id: "IN-20261219-zzzz", note: "x" })).toThrow(WriteError);
    expect(fileInbox(buildWorkspace(root), { id: e.id, items: ["WI-0099"] })).toMatchObject({ status: "filed", filed: { items: ["WI-0099"], by: "agent" } });
    expect(listInbox(buildWorkspace(root), "new")).toEqual([]);
    expect(buildModel(root).diagnostics.filter((d) => d.level === "error")).toEqual([]);
  });
  it("ENG-TC-114 an ask becomes a planned item bound to the place, or an entry on an open item", () => {
    const root = tempCopy();
    const now = new Date("2026-12-19T12:00:00Z");
    const a = askWork(buildWorkspace(root), { module: "plat.drv", facet: "runtime", block: "cmd", text: "Split this into send and wait", now });
    expect(a).toMatchObject({ item: "WI-0003", created: true });
    const it = buildModel(root).work.items.find((i) => i.id === "WI-0003")!;
    expect(it).toMatchObject({ status: "planned", touches: ["plat.drv"], place: { module: "plat.drv", facet: "runtime", block: "cmd" }, title: "Split this into send and wait" });
    expect(it.release).toBeUndefined();
    expect(it.thread![0]).toMatchObject({ from: "human", kind: "ask", place: { block: "cmd" } });
    const b = askWork(buildWorkspace(root), { module: "plat.drv", text: "Also fill in the error cases", item: "WI-0001" });
    expect(b).toMatchObject({ item: "WI-0001", created: false, entry: { kind: "ask", place: { module: "plat.drv" } } });
    expect(() => askWork(buildWorkspace(root), { module: "plat.drv", facet: "runtime", block: "nope", text: "x" })).toThrow(WriteError);
    expect(() => askWork(buildWorkspace(root), { module: "plat.drv", text: " " })).toThrow(WriteError);
    expect(() => askWork(buildWorkspace(root), { module: "nope", text: "x" })).toThrow(WriteError);
    fs.mkdirSync(path.join(root, "plat/work/items"), { recursive: true });
    const c = askWork(buildWorkspace(root), { module: "plat.drv", text: "Goes to the repo's own work" });
    expect(fs.existsSync(path.join(root, `plat/work/items/${c.item}.yaml`))).toBe(true);
    expect(buildModel(root).diagnostics.filter((d) => d.level === "error")).toEqual([]);
  });
  it("ENG-TC-115 a report keeps the files it lists; absolute or escaping paths are refused", () => {
    const root = tempCopy();
    const e = postThread(buildWorkspace(root), "WI-0001", { from: "agent:worker", kind: "report", text: "CRC added", files: ["plat/drv/src/drv.c", " plat/drv/test/t.c "] });
    expect(e.files).toEqual(["plat/drv/src/drv.c", "plat/drv/test/t.c"]);
    expect(buildModel(root).work.items.find((i) => i.id === "WI-0001")!.thread!.at(-1)!.files).toHaveLength(2);
    expect(() => postThread(buildWorkspace(root), "WI-0001", { from: "a", kind: "report", text: "x", files: ["/etc/passwd"] })).toThrow(WriteError);
    expect(() => postThread(buildWorkspace(root), "WI-0001", { from: "a", kind: "report", text: "x", files: ["../out"] })).toThrow(WriteError);
  });
});

describe("static package", () => {
  const TEMPLATE = "<!doctype html><html><head><title>hub</title></head><body><div id=root></div></body></html>";
  const modelIn = (html: string) => JSON.parse(/<script id="devkit-model" type="application\/json">([\s\S]*?)<\/script>/.exec(html)![1]);

  it("ENG-TC-120 writes index.html with the model inlined, and model.json", () => {
    const root = tempCopy();
    edit(root, "plat/module.yaml", "summary: Shared HAL, drivers and ports.", 'summary: "Shared HAL </script><b>x</b>"');
    write(root, "t/index.html", TEMPLATE);
    const out = path.join(root, "out");
    const r = writeSite(buildWorkspace(root), { out, template: path.join(root, "t/index.html") });
    expect(r).toMatchObject({ dir: out, repo: null, modules: 7 });
    const html = read(root, "out/index.html");
    expect(html).not.toContain("</script><b>");
    const inl = modelIn(html);
    expect(inl.modules.plat.summary).toBe("Shared HAL </script><b>x</b>");
    expect(inl).toEqual(JSON.parse(read(root, "out/model.json")));
    expect(modelIn(inlineModel(html, { ...inl, generatedAt: "again" })).generatedAt).toBe("again"); // re-inlining replaces
    expect((inlineModel(html, inl).match(/devkit-model/g) ?? []).length).toBe(1);
  });

  it("ENG-TC-120 a repo package holds that repo only, with no drill out of it", () => {
    const root = tempCopy();
    write(root, "t/index.html", TEMPLATE);
    const r = writeSite(buildWorkspace(root), { repo: "prod", template: path.join(root, "t/index.html") });
    expect(r).toMatchObject({ dir: path.join(root, "prod/build/site"), repo: "prod" });
    const m = JSON.parse(read(root, "prod/build/site/model.json"));
    expect(Object.keys(m.modules).sort()).toEqual(["prod", "prod.app", "workspace"]);
    expect(m.modules.workspace.children).toEqual(["prod"]);
    expect(m.workspace).toMatchObject({ title: "Mini product", repos: [{ id: "prod" }] });
    expect(m.work.items.map((i: { id: string }) => i.id)).toEqual(["WI-0002"]); // touches prod.app
    expect(m.work.releases.map((x: { id: string }) => x.id)).toEqual(["R-0.1.0"]);
    for (const mod of Object.values(m.modules) as { facets: { nodes: { module?: string; facet?: string }[] }[] }[])
      for (const f of mod.facets) for (const n of f.nodes) {
        if (n.module) expect(m.modules[n.module]).toBeDefined();
        if (n.facet) expect(m.modules[n.facet.split("#")[0]]).toBeDefined();
      }
    expect(() => writeSite(buildWorkspace(root), { repo: "nope", template: path.join(root, "t/index.html") })).toThrow(/unknown repo/);
    expect(() => writeSite(buildWorkspace(root), { template: path.join(root, "missing.html") })).toThrow(/build:site/);
  });
});

describe("import a repo", () => {
  it("ENG-TC-121 refuses credentials and non-git URLs; ids from URLs", () => {
    for (const ok of ["https://github.com/acme/thermo.git", "ssh://git@host/acme/x.git", "git@github.com:acme/x.git", "github.com:acme/x.git"]) expect(() => checkCloneUrl(ok)).not.toThrow();
    for (const bad of ["https://u:p@github.com/a/b.git", "https://ghp_token@github.com/a/b.git", "ssh://u:p@host/x.git", "u:p@github.com:a/b.git", "-uhttps://x", "ftp://x/y", "/abs/path", "", "a b", "file:///srv/x"])
      expect(() => checkCloneUrl(bad), bad).toThrow(WriteError);
    expect(() => checkCloneUrl("u:p@github.com:a/b.git")).toThrow(/credentials/);
    expect(() => checkCloneUrl("file:///srv/x", { allowFile: true })).not.toThrow(); // CLI only, with --allow-file
    expect(idFromUrl("https://x/acme/Thermo-Alarm.git")).toBe("thermo-alarm");
    expect(idFromUrl("git@github.com:acme/core.git/")).toBe("core");
  });

  it("ENG-TC-121 clones main with submodules and adds it to the workspace file", async () => {
    const root = tempCopy();
    const url = makeGitRepo("ext");
    edit(root, "devkit.workspace.yaml", "repos:", "# the repos of this workspace\nrepos:");
    const r = await importRepo(buildWorkspace(root), { url, allowFile: true });
    expect(r).toEqual({ id: "ext", path: "repos/ext", url, branch: "main", module: "ext", modules: 1, errors: 0 });
    expect(read(root, "repos/ext/sub/file.txt")).toContain("from the submodule");
    const ws = read(root, "devkit.workspace.yaml");
    expect(YAML.parse(ws).repos.at(-1)).toEqual({ id: "ext", path: "repos/ext", url });
    expect(ws).toContain("# the repos of this workspace"); // comments kept
    const m = buildModel(root);
    expect(m.modules.ext).toMatchObject({ repo: "ext", parent: "workspace" });
    expect(m.workspace.repos.find((x) => x.id === "ext")).toMatchObject({ url, module: "ext" });
    expect(m.diagnostics.filter((d) => d.level === "error")).toEqual([]);
    await expect(importRepo(buildWorkspace(root), { url, allowFile: true })).rejects.toThrow(/already in the workspace/);
    await expect(importRepo(buildWorkspace(root), { url, allowFile: true, id: "ext2", path: "repos/ext" })).rejects.toThrow(/already exists/);
    await expect(importRepo(buildWorkspace(root), { url, allowFile: true, id: "ext3", path: "../out" })).rejects.toThrow(/inside the workspace/);
    await expect(importRepo(buildWorkspace(root), { url, allowFile: true, id: "ext4", branch: "nope" })).rejects.toThrow(/git clone failed/);
    expect(fs.existsSync(path.join(root, "repos/ext4"))).toBe(false);
    const plain = makeGitRepo("plain", { module: false });
    await expect(importRepo(buildWorkspace(root), { url: plain, allowFile: true })).rejects.toThrow(/not a Dev Kit repo/);
    expect(fs.existsSync(path.join(root, "repos/plain"))).toBe(false);
  });
});

describe("verification key in verify", () => {
  it("ENG-TC-122 a run records key and identity; it reruns only when the key changes, and says why", async () => {
    const root = tempCopy();
    write(root, "tools/Dockerfile", "FROM node:22\n");
    edit(root, "devkit.workspace.yaml", "repos:", "envs:\n  host: { image: { file: tools/Dockerfile } }\nrepos:");
    let out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0]).toMatchObject({ outcome: "pass", why: ["no record"] });
    const rec = traveler(root, "plat/drv").records!.at(-1)!;
    const v = buildModel(root).modules["plat.drv"].verify[0];
    expect(rec).toMatchObject({ key: v.key, identity: v.identity });
    expect(v.status).toBe("verified");
    out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0]).toMatchObject({ outcome: "skipped", reason: "unchanged" });
    write(root, "tools/Dockerfile", "FROM node:24\n");
    out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0].outcome).toBe("pass");
    expect(out[0].why![0]).toMatch(/^image: /);
    const a = attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "agent:bench", result: "pass" });
    expect(a.key).toBeUndefined(); // no identity on that env: the closure is the key, as before
  });
});

describe("agent status", () => {
  it("ENG-TC-123 one file per agent: start, report, wait, done; stale after 15 minutes; never hashed", () => {
    const root = tempCopy();
    const before = buildModel(root);
    const t0 = new Date("2026-12-19T10:00:00Z");
    const a = postAgent(buildWorkspace(root), { id: "w1", role: "builder", item: "WI-0001", doing: "starting", state: "running", now: t0 });
    expect(a).toMatchObject({ id: "w1", role: "builder", item: "WI-0001", release: "R-0.1.0", state: "running", started: t0.toISOString(), updated: t0.toISOString() });
    expect(YAML.parse(read(root, ".devkit/records/agents/w1.yaml")).id).toBe("w1");
    const t1 = new Date(t0.getTime() + 60_000);
    postAgent(buildWorkspace(root), { id: "w1", doing: "waiting for an answer", state: "waiting", now: t1 });
    const b = postAgent(buildWorkspace(root), { id: "w1", doing: "back at it", now: t1 });
    expect(b).toMatchObject({ state: "waiting", started: t0.toISOString(), item: "WI-0001" }); // a report keeps the state unless given
    expect(b.log!.map((l) => l.state)).toEqual(["running", "waiting", "waiting"]);
    expect(listAgents(buildWorkspace(root), { now: new Date(t1.getTime() + AGENT_STALE_MS + 1) })[0].stale).toBe(true);
    expect(listAgents(buildWorkspace(root), { now: t1 })[0].stale).toBe(false);
    postAgent(buildWorkspace(root), { id: "w1", state: "done", now: t1 });
    expect(listAgents(buildWorkspace(root), { now: new Date(t1.getTime() + 10 * AGENT_STALE_MS) })[0]).toMatchObject({ state: "done", stale: false });
    expect(postAgent(buildWorkspace(root), { id: "w1", doing: "one more thing", now: t1 }).state).toBe("running"); // reporting again = working again
    postAgent(buildWorkspace(root), { id: "w2", now: new Date(t1.getTime() + 1000) });
    const feed = agentsFeed(buildWorkspace(root), { now: t1 });
    expect(feed.agents.map((x) => x.id)).toEqual(["w2", "w1"]); // most recent first
    expect(feed.releases).toEqual([{ id: "R-0.1.0", title: "First release", status: "locked", repo: null, items: 2, done: 0 }]);
    expect(() => postAgent(buildWorkspace(root), { id: "../x" })).toThrow(/bad agent id/);
    expect(() => postAgent(buildWorkspace(root), { id: "w3", item: "WI-9" })).toThrow(/unknown work item/);
    expect(() => postAgent(buildWorkspace(root), { id: "w3", state: "sleeping" as "done" })).toThrow(/state/);
    const after = buildModel(root);
    expect(after.modules.workspace.hash).toBe(before.modules.workspace.hash);
    expect(after.diagnostics.filter((d) => d.level === "error")).toEqual([]);
  });
  it("ENG-TC-116 sketch marks go into any facet's draft; derived facets take marks only; one work item is filed", () => {
    const root = tempCopy();
    const hash = () => buildModel(root).modules["plat.drv"].hash;
    const before = hash();
    const note = { op: "add", id: "m-1", type: "note", x: 10, y: 20, w: 160, h: 90, text: "Split this" };
    const arrow = { op: "add", id: "m-2", type: "arrow", x: 0, y: 0, x2: 100, y2: 40 };
    expect(putDraft(buildWorkspace(root), "plat.drv", "runtime", { marks: [note, arrow] })!.marks).toHaveLength(2);
    expect(putDraft(buildWorkspace(root), "plat.drv", "overview", { marks: [note] })).toMatchObject({ facet: "overview", marks: [note] });
    expect(fs.existsSync(path.join(root, "plat/drv/facets/overview.draft.yaml"))).toBe(true);
    const m = buildModel(root);
    expect(m.modules["plat.drv"].facets.find((f) => f.id === "overview")!.draft!.marks).toEqual([note]);
    expect(m.modules["plat.drv"].facets.find((f) => f.id === "runtime")!.draft!.marks).toHaveLength(2);
    expect(hash()).toBe(before);
    expect(m.diagnostics.filter((d) => d.level === "error")).toEqual([]);
    expect(() => putDraft(buildWorkspace(root), "plat.drv", "overview", { nodes: [{ op: "add", id: "d-1", kind: "step", label: "x" }] })).toThrow(WriteError);
    expect(() => putDraft(buildWorkspace(root), "plat.drv", "runtime", { marks: [{ op: "add", id: "m-3", type: "blob", x: 0, y: 0 }] })).toThrow(WriteError);
    expect(() => putDraft(buildWorkspace(root), "plat.drv", "nope", { marks: [note] })).toThrow(WriteError);
    const a = fileDraftWork(buildWorkspace(root), "plat.drv", "overview");
    expect(a).toMatch(/^WI-\d{4}$/);
    expect(fileDraftWork(buildWorkspace(root), "plat.drv", "overview")).toBe(a);
    expect(buildModel(root).work.items.find((i) => i.id === a)).toMatchObject({ status: "planned", place: { module: "plat.drv", facet: "overview" } });
    expect(putDraft(buildWorkspace(root), "plat.drv", "overview", { marks: [] })).toBeNull();
    expect(fs.existsSync(path.join(root, "plat/drv/facets/overview.draft.yaml"))).toBe(false);
  });
});

describe("one safe store (WI-0036)", () => {
  it("ENG-TC-124 a corrupt record is an error, never replaced; writes stay inside, through no symlink", () => {
    const root = tempCopy();
    write(root, "plat/drv/traveler.json", "{ not json");
    expect(() => attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "agent:a", result: "pass" })).toThrow(/not valid JSON/);
    expect(read(root, "plat/drv/traveler.json")).toBe("{ not json"); // untouched
    write(root, "plat/drv/traveler.json", JSON.stringify({ devkit: 1, module: "plat.drv", records: [{ env: "host" }] }));
    expect(() => attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "agent:a", result: "pass" })).toThrow(/not a valid traveler/);
    write(root, "plat/drv/traveler.json", JSON.stringify({ devkit: 1, module: "other" }));
    expect(() => attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "agent:a", result: "pass" })).toThrow(/belongs to 'other'/);
    fs.rmSync(path.join(root, "plat/drv/traveler.json"));
    expect(attest(buildWorkspace(root), "plat.drv", "hw:bench", { by: "agent:a", result: "pass" }).result).toBe("pass"); // missing = new
    // other record files: reviews.json, feedback.yaml, a work item
    write(root, ".devkit/reviews.json", "garbage");
    expect(() => approve(buildWorkspace(root), "plat.drv", { by: "human:a" })).toThrow(/reviews.json is not valid JSON/);
    write(root, "plat/drv/feedback.yaml", "items: [unclosed");
    expect(() => addFeedback(buildWorkspace(root), { module: "plat.drv", text: "x" })).toThrow(/not valid YAML/);
    expect(read(root, "plat/drv/feedback.yaml")).toBe("items: [unclosed");
    // confinement after resolving symlinks
    const outside = fs.mkdtempSync(path.join(path.dirname(root), "devkit-out-"));
    fs.symlinkSync(outside, path.join(root, "plat/linked"));
    expect(() => safeWrite(path.join(root, "plat"), path.join(root, "plat/linked/x.txt"), "x")).toThrow(/outside/);
    expect(fs.existsSync(path.join(outside, "x.txt"))).toBe(false);
    fs.symlinkSync(path.join(outside, "target.txt"), path.join(root, "plat/link.txt"));
    expect(() => safeWrite(path.join(root, "plat"), path.join(root, "plat/link.txt"), "x")).toThrow(/symlink/);
    expect(() => safeRemove(path.join(root, "plat"), path.join(outside, "y"))).toThrow(/outside/);
    safeWrite(path.join(root, "plat"), path.join(root, "plat/new/deep.txt"), Buffer.from([1, 2, 3]));
    expect([...fs.readFileSync(path.join(root, "plat/new/deep.txt"))]).toEqual([1, 2, 3]);
    expect(fs.readdirSync(path.join(root, "plat/new"))).toEqual(["deep.txt"]); // no temp file left
  });

  it("ENG-TC-124 one write lock: nested calls pass, a stale lock is taken over, a held one makes the writer wait then give up", () => {
    const root = tempCopy();
    expect(withWriteLock(root, () => withWriteLock(root, () => 7))).toBe(7);
    expect(fs.existsSync(lockFile(root))).toBe(false);
    write(root, ".devkit/write.lock", JSON.stringify({ pid: 1, host: "elsewhere", at: "x" }));
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lockFile(root), old, old);
    expect(withWriteLock(root, () => "took over")).toBe("took over");
    write(root, ".devkit/write.lock", JSON.stringify({ pid: 1, host: "elsewhere", at: "x" }));
    const t0 = Date.now();
    expect(() => withWriteLock(root, () => 1, { waitMs: 300 })).toThrow(/write lock/);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
  });

  it("ENG-TC-124 writers in separate processes lose no update", async () => {
    const root = tempCopy();
    const n = 6;
    const one = () => new Promise<number>((resolve) => {
      const c = spawn(process.execPath, [path.join(ENGINE_DIR, "bin/devkit.mjs"), "verify", "plat.drv", "--attest", "hw:bench", "--by", "worker-a", "--result", "pass", "--root", root], { stdio: "ignore" });
      c.on("close", (code) => resolve(code ?? 1));
    });
    const codes = await Promise.all(Array.from({ length: n }, one));
    expect(codes).toEqual(Array(n).fill(0));
    expect(traveler(root, "plat/drv").records!.filter((r) => r.env === "hw:bench")).toHaveLength(n);
  }, 60_000);

  it("ENG-TC-125 verify: files changed during the run record nothing; a timeout kills the whole group; output is capped", async () => {
    let root = tempCopy();
    edit(root, "plat/drv/module.yaml", "run: node test/run.mjs", "run: node test/run.mjs && echo '// edited' >> src/drv.c");
    let out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0]).toMatchObject({ outcome: "changed" });
    expect(out[0].reason).toMatch(/nothing recorded/);
    expect(fs.existsSync(path.join(root, "plat/drv/traveler.json"))).toBe(false);

    root = tempCopy();
    edit(root, "plat/drv/module.yaml", "run: node test/run.mjs", "run: \"sleep 30 & echo $! > child.pid; wait\"");
    out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host", timeoutMs: 700 });
    expect(out[0].outcome).toBe("fail");
    const pid = Number(read(root, "plat/drv/child.pid").trim());
    await new Promise((r) => setTimeout(r, 200));
    // gone, or a zombie waiting for a reaper (PID 1 in a container may never reap it): either way not running
    let state = "gone";
    try { state = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]?.[0] ?? "gone"; } catch { /* gone */ }
    expect(["gone", "Z", "X"]).toContain(state);

    root = tempCopy();
    edit(root, "plat/drv/module.yaml", "run: node test/run.mjs", "run: \"node test/run.mjs && node -e \\\"process.stdout.write('x'.repeat(300000))\\\"\"");
    out = await verifyModule(buildWorkspace(root), "plat.drv", { env: "host" });
    expect(out[0]).toMatchObject({ outcome: "pass", cases: { "DRV-TC-001": "pass", "DRV-TC-002": "pass" } });
    expect(out[0].output!.length).toBeLessThanOrEqual(OUTPUT_KEEP);
  }, 30_000);
});

describe("chat with agents (WI-0018)", () => {
  it("ENG-TC-126 one thread per agent, read marks per side, never hashed; a broken thread is refused", () => {
    const root = tempCopy();
    const hash0 = buildModel(root).modules.workspace.hash;
    const t0 = new Date("2026-12-19T10:00:00Z");
    const m1 = postChat(buildWorkspace(root), "director", { from: "human", text: "Status of WI-0001?", item: "WI-0001", now: t0 });
    expect(m1).toEqual({ id: 1, at: t0.toISOString(), from: "human", text: "Status of WI-0001?", item: "WI-0001" });
    expect(listChats(buildWorkspace(root))[0]).toMatchObject({ agent: "director", messages: 1, unread: { human: 0, agent: 1 } });
    postChat(buildWorkspace(root), "director", { from: "agent", text: "CRC done, tests next." });
    let t = readChat(buildWorkspace(root), "director");
    expect(t.messages.map((m) => [m.id, m.from])).toEqual([[1, "human"], [2, "agent"]]);
    expect(t.unread).toEqual({ human: 1, agent: 0 }); // the agent answered, so it had read
    t = readChat(buildWorkspace(root), "director", { as: "human", markRead: true });
    expect(t.unread).toEqual({ human: 0, agent: 0 });
    expect(readChat(buildWorkspace(root), "director", { since: 1 }).messages.map((m) => m.id)).toEqual([2]);
    expect(YAML.parse(read(root, ".devkit/records/chat/director.yaml")).read).toEqual({ human: 2, agent: 2 });
    expect(() => postChat(buildWorkspace(root), "../x", { from: "human", text: "x" })).toThrow(/bad agent id/);
    expect(() => postChat(buildWorkspace(root), "w", { from: "human", text: " " })).toThrow(/needs `text`/);
    expect(() => postChat(buildWorkspace(root), "w", { from: "human", text: "x".repeat(20_001) })).toThrow(/over 20000/);
    expect(() => postChat(buildWorkspace(root), "w", { from: "human", text: "x", item: "WI-9" })).toThrow(/unknown work item/);
    expect(() => postChat(buildWorkspace(root), "w", { from: "robot" as "agent", text: "x" })).toThrow(/human or agent/);
    expect(buildModel(root).modules.workspace.hash).toBe(hash0);
    write(root, ".devkit/records/chat/broken.yaml", "messages: [unclosed");
    expect(() => postChat(buildWorkspace(root), "broken", { from: "human", text: "x" })).toThrow(/not valid YAML/);
    expect(read(root, ".devkit/records/chat/broken.yaml")).toBe("messages: [unclosed");
    expect(listChats(buildWorkspace(root)).map((c) => c.agent)).toEqual(["director"]); // the broken one is skipped in the list
  });
});

describe("chat attachments (WI-0048)", () => {
  it("ENG-TC-129 files beside the thread, named by message, served only when named, never hashed", () => {
    const root = tempCopy();
    const hash0 = buildModel(root).modules.workspace.hash;
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    const m = postChat(buildWorkspace(root), "director", { from: "human", text: "", attachments: [
      { data: `data:image/png;base64,${png.toString("base64")}`, name: "../../shot.png" },
      { type: "text/html", data: Buffer.from("<script>x</script>").toString("base64"), name: 'notes "a".html' },
    ] });
    expect(m.attachments).toEqual([
      { name: "shot.png", file: "1-1.png", type: "image/png", bytes: 8, image: true },
      { name: "notes _a_.html", file: "1-2.html", type: "text/html", bytes: 18, image: false },
    ]);
    expect(fs.readFileSync(path.join(root, ".devkit/records/chat/director/1-1.png"))).toEqual(png);
    expect(chatAttachment(buildWorkspace(root), "director", "1-2.html")).toMatchObject({ image: false, path: fs.realpathSync(path.join(root, ".devkit/records/chat/director/1-2.html")) });
    expect(chatAttachment(buildWorkspace(root), "director", "9-1.png")).toBeUndefined(); // no message names it
    expect(chatAttachment(buildWorkspace(root), "director", "../director.yaml")).toBeUndefined();
    expect(() => chatAttachment(buildWorkspace(root), "../x", "1-1.png")).toThrow(/bad agent id/);
    const many = Array.from({ length: 5 }, () => ({ data: png.toString("base64") }));
    expect(() => postChat(buildWorkspace(root), "director", { from: "human", text: "x", attachments: many })).toThrow(/more than 4/);
    expect(() => postChat(buildWorkspace(root), "director", { from: "human", text: "x", attachments: [{ data: "" }] })).toThrow(/attachment 1 is empty/);
    expect(() => postChat(buildWorkspace(root), "director", { from: "human", text: "x", attachments: [{ data: Buffer.alloc(5_000_001).toString("base64") }] })).toThrow(/over 5 MB/);
    expect(() => postChat(buildWorkspace(root), "director", { from: "human", text: "", attachments: [] })).toThrow(/needs `text` or an attachment/);
    // the inbox keeps its images-only rule through the same decoder
    expect(() => addInbox(buildWorkspace(root), { text: "x", images: [{ type: "text/html", data: "eA==" }] })).toThrow(/image 1: type 'text\/html' is not png/);
    // a message dropping out of the last CHAT_KEEP takes its files with it
    const t = YAML.parse(read(root, ".devkit/records/chat/director.yaml"));
    t.messages.push(...Array.from({ length: CHAT_KEEP - 1 }, (_, i) => ({ id: i + 2, at: "2026-12-19T10:00:00.000Z", from: "agent", text: "x" })));
    write(root, ".devkit/records/chat/director.yaml", YAML.stringify(t));
    postChat(buildWorkspace(root), "director", { from: "agent", text: "one more" });
    expect(fs.existsSync(path.join(root, ".devkit/records/chat/director/1-1.png"))).toBe(false);
    expect(buildModel(root).modules.workspace.hash).toBe(hash0);
  });
});

describe("agent activity", () => {
  it("ENG-TC-128 activity log capped at 200, online within 90 s, beat touches updated only, never hashed", () => {
    const root = tempCopy();
    const before = buildModel(root);
    const t0 = new Date("2026-12-19T10:00:00Z");
    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    postAgent(buildWorkspace(root), { id: "dir", doing: "plan", now: t0 });
    expect(logAgent(buildWorkspace(root), { id: "dir", text: " reading SPEC ", kind: "read", now: at(10) })).toEqual({ at: at(10).toISOString(), text: "reading SPEC", kind: "read" });
    expect(logAgent(buildWorkspace(root), { id: "dir", text: "next", now: at(20) }).kind).toBe("step");
    const view = () => listAgents(buildWorkspace(root), { now: at(20 + 90) })[0];
    expect(view()).toMatchObject({ online: true, doing: "plan", activity: [{ kind: "read" }, { kind: "step" }] });
    expect(listAgents(buildWorkspace(root), { now: at(20 + 91) })[0].online).toBe(false);
    const b = beatAgent(buildWorkspace(root), "dir", at(200));
    expect(b).toMatchObject({ updated: at(200).toISOString(), doing: "plan", state: "running" });
    expect(b.log).toHaveLength(1); // a beat adds no report
    expect(beatAgent(buildWorkspace(root), "fresh", t0)).toMatchObject({ id: "fresh", state: "running" });
    for (let i = 0; i < 210; i++) logAgent(buildWorkspace(root), { id: "dir", text: `n${i}`, now: at(300) });
    const log = JSON.parse(read(root, ".devkit/records/agents/dir.log.json"));
    expect(log).toHaveLength(200);
    expect(log.at(-1).text).toBe("n209");
    expect(listAgents(buildWorkspace(root), { now: at(300) }).find((a) => a.id === "dir")!.activity).toHaveLength(20);
    expect(() => logAgent(buildWorkspace(root), { id: "../x", text: "a" })).toThrow(/bad agent id/);
    expect(() => logAgent(buildWorkspace(root), { id: "dir", text: "  " })).toThrow(/activity text/);
    expect(() => logAgent(buildWorkspace(root), { id: "dir", text: "a", kind: "nope" as never })).toThrow(/kind must be/);
    expect(buildModel(root).modules.workspace.hash).toBe(before.modules.workspace.hash);
  });
});

describe("attention queue (WI-0045)", () => {
  it("ENG-TC-130 ranks what waits on the owner from every store, grouped by topic", () => {
    const root = tempCopy();
    const now = new Date("2026-12-17T11:00:00Z"); // WI-0001's open question is 7 days old
    edit(root, "work/items/WI-0002.yaml", "status: planned", "status: blocked\ntopic: bench");
    write(root, "work/items/WI-0003.yaml", [
      "id: WI-0003", "title: Pick a bus speed", "type: chore", "status: review", "topic: bench", "thread:",
      '  - { at: "2026-12-17T10:00:00Z", from: "agent:w", kind: decision, open: true, text: "Use 400 kHz?" }',
      '  - { at: "2026-12-17T10:30:00Z", from: "human:dev", kind: question, open: true, text: "Why not 100?" }',
      '  - { at: "2026-12-17T10:40:00Z", from: "agent:w", kind: decision, text: "Closed one" }', ""].join("\n"));
    addFeedback(buildWorkspace(root), { module: "plat.drv", text: "Retry once", by: "agent" });
    addInbox(buildWorkspace(root), { text: "Look at WI-0003", targets: [{ kind: "item", item: "WI-0003" }], now });
    postChat(buildWorkspace(root), "director", { from: "agent", text: "Need you", item: "WI-0001", now });
    postChat(buildWorkspace(root), "quiet", { from: "human", text: "only mine" });
    const built = buildWorkspace(root);
    const q = attention(built, { now });
    expect(q.formula).toBe(ATTENTION_FORMULA);
    const all = q.groups.flatMap((g) => g.entries);
    expect(q.total).toBe(all.length);
    const kinds = all.map((e) => `${e.kind}:${e.source.id}`).sort();
    const approvals = Object.values(built.model.modules).filter((m) => m.status === "verified" && !m.approved).map((m) => `approval:${m.id}`);
    expect(kinds).toEqual([...approvals, "blocked:WI-0002", "chat:director", "decision:WI-0003", "feedback:" + built.model.feedback[0]!.id,
      `inbox:${listInbox(built, "new")[0]!.id}`, "question:WI-0001", "review:WI-0003", "unfiled:quiet"].sort());
    // the owner's own question is not listed; his unanswered chat message with no item is, as unfiled (ENG-REQ-139)
    const question = all.find((e) => e.kind === "question")!;
    expect(question).toMatchObject({ topic: "general", impact: 5, urgency: 2, rank: 10, age: 7 * 86400, link: "/api/work/WI-0001",
      source: { type: "item", id: "WI-0001", entry: 1 } }); // question 4 + 1 for the locked release; 7 days old
    expect(all.find((e) => e.kind === "blocked")).toMatchObject({ topic: "bench", impact: 6, urgency: 1, rank: 6, at: null, age: null });
    expect(all.find((e) => e.kind === "inbox")).toMatchObject({ topic: "bench", impact: 2, source: { item: "WI-0003" } });
    expect(all.find((e) => e.kind === "chat")).toMatchObject({ topic: "general", impact: 3, link: "/api/chat/director" });
    for (const g of q.groups) {
      expect(g.entries.every((e) => e.topic === g.topic)).toBe(true);
      expect(g.rank).toBe(Math.max(...g.entries.map((e) => e.rank)));
    }
    expect(q.groups.map((g) => g.rank)).toEqual([...q.groups.map((g) => g.rank)].sort((a, b) => b - a));
  });
});

describe("feedback traceability (WI-0064)", () => {
  it("ENG-TC-138 the engine records the sources an item was made from, and only real ones", () => {
    const root = tempCopy();
    const b = () => buildWorkspace(root);
    postChat(b(), "director", { from: "human", text: "The read needs a timeout" });
    const fb = addFeedback(b(), { module: "plat.drv", text: "Say what the unit is" });
    const note = addInbox(b(), { text: "Group these two" });
    const a = askWork(b(), { module: "plat.drv", text: "Add a read timeout", from: [{ chat: "director#1" }] });
    const item = () => buildModel(root).work.items.find((i) => i.id === a.item)!;
    expect(item().from).toEqual([{ chat: "director#1" }]);
    expect(setItemSources(b(), a.item, [{ feedback: fb.id }, { chat: "director#1" }])).toEqual([{ chat: "director#1" }, { feedback: fb.id }]);
    askWork(b(), { module: "plat.drv", text: "Also on retry", item: a.item, from: [{ inbox: note.id }] });
    expect(item().from).toEqual([{ chat: "director#1" }, { feedback: fb.id }, { inbox: note.id }]);
    expect(buildModel(root).work.sources[`feedback:${fb.id}`]).toEqual([{ id: a.item, status: "planned" }]);
    // comments in the item file are kept
    edit(root, "work/items/WI-0001.yaml", /^id: WI-0001$/m, "# keep me\nid: WI-0001");
    setItemSources(b(), "WI-0001", [{ chat: "director#1" }]);
    expect(read(root, "work/items/WI-0001.yaml")).toContain("# keep me");
    expect(setItemSources(b(), "WI-0001", [{ inbox: note.id }], { replace: true })).toEqual([{ inbox: note.id }]);
    setItemSources(b(), "WI-0001", [], { replace: true });
    expect(buildModel(root).work.items.find((i) => i.id === "WI-0001")!.from).toBeUndefined();
    for (const bad of [[{ chat: "director#2" }], [{ chat: "nobody#1" }], [{ inbox: "IN-20990101-0000" }], [{ feedback: "FB-20990101-0000" }],
      [{ chat: "director" }], [{ chat: "director#1", inbox: note.id }], [{ mail: "x" }], [null], "director#1"])
      expect(() => setItemSources(b(), "WI-0001", bad), JSON.stringify(bad)).toThrow(WriteError);
    expect(() => setItemSources(b(), "WI-0404", [{ chat: "director#1" }])).toThrow(WriteError);
    const before = item().from;
    expect(() => askWork(b(), { module: "plat.drv", text: "x", item: a.item, from: [{ chat: "director#9" }] })).toThrow(WriteError);
    expect(item().from).toEqual(before);
    expect(item().thread).toHaveLength(2); // a bad source writes nothing
    // filing an inbox note records it on each item that exists
    const n2 = addInbox(b(), { text: "One more" });
    fileInbox(b(), { id: n2.id, items: ["WI-0002", "WI-0099"] });
    expect(buildModel(root).work.items.find((i) => i.id === "WI-0002")!.from).toEqual([{ inbox: n2.id }]);
    expect(buildModel(root).diagnostics.filter((d) => d.level === "error")).toEqual([]);
  });

  it("ENG-TC-139 an owner chat message with no item and no answer is listed as unfiled", () => {
    const root = tempCopy();
    const b = () => buildWorkspace(root);
    const now = new Date("2026-12-20T12:00:00Z");
    postChat(b(), "director", { from: "human", text: "answered later", now });
    postChat(b(), "director", { from: "agent", text: "on it", now });
    postChat(b(), "director", { from: "human", text: "made into an item", now });
    postChat(b(), "director", { from: "human", text: "about WI-0002, nothing yet", item: "WI-0002", now });
    postChat(b(), "w1", { from: "agent", text: "hello", now });
    askWork(b(), { module: "plat.drv", text: "the item", from: [{ chat: "director#3" }] });
    edit(root, "work/items/WI-0002.yaml", "status: planned", "status: planned\ntopic: bench");
    const unfiled = attention(b(), { now }).groups.flatMap((g) => g.entries).filter((e) => e.kind === "unfiled");
    expect(unfiled).toHaveLength(1);
    expect(unfiled[0]).toMatchObject({ title: "No item or answer yet: about WI-0002, nothing yet", topic: "bench", impact: 3, // unfiled 2 + 1 for the locked release
      source: { type: "chat", id: "director", agent: "director", entry: 4, item: "WI-0002" }, link: "/api/chat/director" });
  });
});

describe("review backlog (WI-0046)", () => {
  it("ENG-TC-131 lists unseen items, modules and docs with links; seen marks live in the records dir", () => {
    const root = tempCopy();
    const ids = (owner?: string) => reviewBacklog(buildWorkspace(root), owner).entries.map((e) => `${e.kind}:${e.id}`);
    const first = reviewBacklog(buildWorkspace(root));
    const model = buildModel(root);
    expect(first.entries.filter((e) => e.kind === "module").map((e) => e.id).sort()).toEqual(Object.keys(model.modules).sort());
    expect(ids()).toContain("doc:plat/README.md");
    expect(first.entries.some((e) => e.kind === "item")).toBe(false); // nothing done or in review yet
    expect(first.entries.find((e) => e.id === "plat.drv")).toMatchObject({ change: "new", seen: null, link: "/api/modules/plat.drv",
      links: { modules: ["plat.drv"], facets: expect.arrayContaining(["plat.drv#runtime"]), files: expect.arrayContaining(["plat/drv/src/drv.c"]) } });
    const hash0 = JSON.stringify(Object.values(model.modules).map((m) => m.hash));
    const at = new Date("2026-12-19T09:00:00Z");
    expect(markSeen(buildWorkspace(root), { all: true, now: at }).marked).toBe(first.total);
    expect(ids()).toEqual([]);
    expect(ids("eve").length).toBe(first.total); // marks are per owner
    expect(JSON.parse(read(root, ".devkit/records/seen/human.json")).modules["plat.drv"].at).toBe(at.toISOString());
    expect(JSON.stringify(Object.values(buildModel(root).modules).map((m) => m.hash))).toBe(hash0);

    edit(root, "plat/drv/src/drv.c", /$/, "\n// changed\n");
    edit(root, "plat/README.md", /$/, "\nMore.\n");
    edit(root, "work/items/WI-0001.yaml", "status: in_progress", "status: done");
    postThread(buildWorkspace(root), "WI-0001", { from: "agent:worker", kind: "report", text: "done", files: ["plat/drv/src/drv.c"] });
    const b = reviewBacklog(buildWorkspace(root));
    expect(b.entries.map((e) => `${e.kind}:${e.id}`)).toEqual(["item:WI-0001", "module:plat.drv", "doc:plat/README.md"]); // a doc-only change is not a module entry
    expect(b.entries[0]).toMatchObject({ change: "new", links: { modules: ["plat.drv"], files: ["plat/drv/src/drv.c"], facets: expect.arrayContaining(["plat.drv#runtime"]) } });
    expect(b.entries[1]).toMatchObject({ change: "changed", seen: at.toISOString(), changed: ["plat/drv/src/drv.c"] });
    expect(b.entries[2]).toMatchObject({ change: "changed", links: { modules: ["plat"], docs: ["plat/README.md"] } });
    markSeen(buildWorkspace(root), { items: ["WI-0001"], docs: ["plat/README.md"] });
    expect(ids()).toEqual(["module:plat.drv"]);
    expect(() => markSeen(buildWorkspace(root), { items: ["WI-9"] })).toThrow(/unknown work item/);
    expect(() => markSeen(buildWorkspace(root), { modules: ["nope"] })).toThrow(/unknown module/);
    expect(() => markSeen(buildWorkspace(root), { docs: ["../x.md"] })).toThrow(/unknown doc/);
    expect(() => reviewBacklog(buildWorkspace(root), "../x")).toThrow(/bad owner id/);
  });
});

describe("usage and cost (WI-0047, WI-0055)", () => {
  it("ENG-TC-132 reads usage from session logs, attributes it through agent windows, prices it by the rate in force", () => {
    const root = tempCopy();
    const logs = path.join(root, "..", path.basename(root) + "-logs");
    const line = (o: Record<string, unknown>) => JSON.stringify(o);
    const msg = (id: string, at: string, model: string, u: Record<string, number>, side = false) =>
      line({ type: "assistant", sessionId: "s1", isSidechain: side, timestamp: at, message: { id, model, content: [{ type: "text", text: "SECRET CONTENT" }], usage: u } });
    write(logs, "proj/s1.jsonl", [
      msg("a", "2026-12-10T09:00:00Z", "m-a", { input_tokens: 1_000_000 }),                    // before any agent window: unattributed
      msg("b", "2026-12-16T10:30:00Z", "m-a", { input_tokens: 10, output_tokens: 999 }),       // same message logged twice: the last line counts
      msg("b", "2026-12-16T10:30:00Z", "m-a", { input_tokens: 1_000_000, output_tokens: 1_000_000 }),
      "{broken", line({ type: "user", message: { content: "usage of nothing" } }),
      msg("z", "2026-12-16T10:31:00Z", "m-a", { input_tokens: 0 }),
      msg("u", "2026-12-16T10:32:00Z", "m-b", { input_tokens: 1_000_000 }),                    // no rate: unpriced
    ].join("\n"));
    write(logs, "proj/s1/subagents/agent-x.jsonl", msg("c", "2026-12-16T10:45:00Z", "m-glob", { cache_creation_input_tokens: 2_000_000, cache_read_input_tokens: 1_000_000 }, true));
    write(logs, "other/s2.jsonl", msg("d", "2026-12-16T10:30:00Z", "m-a", { input_tokens: 5 }));
    write(root, "work/usage.yaml", [
      "devkit: 1", "projects: [proj]", "rates:",
      '  - { model: m-a, from: "2026-01-01", input: 1, output: 2, cache_write: null, cache_read: null }',
      '  - { model: m-a, from: "2026-12-15", input: 3, output: 4 }',
      '  - { model: "m-*", from: "2026-01-01", input: 1, output: 1, cache_write: 2, cache_read: 0.5 }',
      '  - { model: m-b, from: "2026-01-01", input: null, output: 1 }', ""].join("\n"));
    const t0 = new Date("2026-12-16T10:00:00Z"), t1 = new Date("2026-12-16T11:00:00Z");
    for (const [id, item] of [["w1", "WI-0001"], ["w2", "WI-0002"]] as const) {
      postAgent(buildWorkspace(root), { id, item, now: t0 });
      postAgent(buildWorkspace(root), { id, doing: "x", now: t1 });
    }
    const u = usage(buildWorkspace(root), { logs });
    expect(JSON.stringify(u)).not.toMatch(/SECRET|usage of nothing/); // numbers and ids only
    expect(u.logs).toEqual({ found: true, files: 2 }); // `other` is not in projects
    expect(u.total).toMatchObject({ messages: 4, unpriced: 1, tokens: { input: 3_000_000, output: 1_000_000, cache_write: 2_000_000, cache_read: 1_000_000 } });
    // a: 1 M input at the old m-a rate = 1; b: 1 M in + 1 M out at the new rate = 7; c: m-* 2 M cache write + 1 M read = 4.5; u: unpriced
    expect(u.total.cost).toBe(12.5);
    expect(u.unpricedModels).toEqual(["m-b"]);
    expect(u.byRole.agent).toMatchObject({ messages: 1, cost: 4.5 });
    expect(u.byRole.director).toMatchObject({ messages: 3, cost: 8 });
    expect(u.unattributed).toMatchObject({ messages: 1, cost: 1 });
    // b, u and c fall in both agents' windows: half to each item
    const w1 = u.byItem.find((i) => i.item === "WI-0001")!;
    expect(w1).toMatchObject({ release: "R-0.1.0", agents: ["w1"], total: { messages: 1.5, cost: 5.75 }, director: { cost: 3.5 }, agent: { cost: 2.25 } });
    expect(u.byRelease).toEqual([expect.objectContaining({ release: "R-0.1.0", total: expect.objectContaining({ messages: 3, cost: 11.5 }) })]);
    const only = usage(buildWorkspace(root), { logs, item: "WI-0001" });
    expect(only.total).toMatchObject({ messages: 1.5, cost: 5.75 });
    expect(usage(buildWorkspace(root), { logs, from: "2026-12-16T10:40:00Z", to: "2026-12-16" }).total.messages).toBe(1);
    expect(usage(buildWorkspace(root), { logs, to: "2026-12-10" }).total.messages).toBe(1);
    expect(rateFor([{ model: "m-*", from: "2026-01-01" }, { model: "m-a", from: "2026-01-01" }], "m-a", "2026-06-01T00:00:00Z")!.model).toBe("m-a");
    expect(() => usage(buildWorkspace(root), { logs, item: "WI-9" })).toThrow(/unknown work item/);
    expect(() => usage(buildWorkspace(root), { logs, from: "soon" })).toThrow(/bad date/);
    write(root, "work/usage.yaml", "rates:\n  - { model: m, from: yesterday }\n");
    expect(() => usage(buildWorkspace(root), { logs })).toThrow(/from must be YYYY-MM-DD/);
    fs.rmSync(path.join(root, "work/usage.yaml"));
    expect(usage(buildWorkspace(root), { logs: path.join(logs, "none") })).toMatchObject({ logs: { found: false, files: 0 }, rates: { count: 0 } });
  });
});

describe("records layer (WI-0054, LAY-12)", () => {
  const gitIn = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  const gitRepo = () => {
    Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
    const root = tempCopy();
    gitIn(root, "init", "-q", "-b", "main"); gitIn(root, "add", "."); gitIn(root, "commit", "-q", "-m", "source");
    return root;
  };
  it("ENG-TC-136 records branch and worktree per repo; migrate moves the work-dir stores; commit only on the records branch", () => {
    const root = gitRepo();
    const mainHead = gitIn(root, "rev-parse", "main");
    // today's files in the work dir, and a plain records folder from before (seen marks)
    write(root, "work/chat/director.yaml", "devkit: 1\nagent: director\nmessages: [{ id: 1, at: '2026-12-19T10:00:00Z', from: human, text: hi }]\nread: { human: 1, agent: 0 }\n");
    write(root, "work/chat/director/1-1.png", "png");
    write(root, "work/agents/w1.yaml", "devkit: 1\nid: w1\nstate: done\nstarted: '2026-12-19T10:00:00Z'\nupdated: '2026-12-19T10:00:00Z'\n");
    write(root, "work/agents/w2.yaml", "old copy\n");
    write(root, "work/inbox/IN-20261219-a1b2.yaml", "devkit: 1\nid: IN-20261219-a1b2\nat: '2026-12-19T10:00:00Z'\nby: human\nstatus: new\ntext: x\ntargets: []\n");
    write(root, ".devkit/records/seen/human.json", "{}");
    write(root, ".devkit/records/agents/w2.yaml", "newer copy\n");
    const dry = migrateRecords(buildWorkspace(root), { dryRun: true });
    expect(dry.moved.sort()).toEqual(["work/agents/w1.yaml", "work/chat/director.yaml", "work/chat/director/1-1.png", "work/inbox/IN-20261219-a1b2.yaml"]);
    expect(dry.kept).toEqual(["work/agents/w2.yaml"]);
    expect(fs.existsSync(path.join(root, "work/chat/director.yaml")) && !fs.existsSync(path.join(root, ".devkit/records/.git"))).toBe(true);

    const m = migrateRecords(buildWorkspace(root));
    expect(m.moved).toHaveLength(4);
    expect(fs.existsSync(path.join(root, ".devkit/records/.git"))).toBe(true); // a worktree
    expect(gitIn(path.join(root, ".devkit/records"), "symbolic-ref", "--short", "HEAD")).toBe(RECORDS_BRANCH);
    expect(read(root, ".devkit/records/agents/w2.yaml")).toBe("newer copy\n"); // never overwritten
    expect(read(root, "work/agents/w2.yaml")).toBe("old copy\n");
    expect(fs.existsSync(path.join(root, ".devkit/records/seen/human.json"))).toBe(true); // the plain folder moved in
    expect(fs.existsSync(path.join(root, "work/chat")) || fs.existsSync(path.join(root, "work/inbox"))).toBe(false);
    const b = buildWorkspace(root);
    expect(listChats(b).map((c) => c.agent)).toEqual(["director"]);
    expect(listInbox(b).map((e) => e.id)).toEqual(["IN-20261219-a1b2"]);
    expect(listAgents(b, { all: true }).map((a) => a.id)).toContain("w1");
    // main: ignored, nothing committed, no shared history
    expect(() => gitIn(root, "check-ignore", "-q", ".devkit/records/chat/director.yaml")).not.toThrow();
    expect(gitIn(root, "status", "--porcelain", "--", ".devkit")).toBe("");

    const c = commitRecords(b, { message: "records: migrate" });
    expect(c).toMatchObject({ committed: true });
    expect(c.files).toBeGreaterThanOrEqual(5);
    expect(gitIn(root, "rev-parse", "main")).toBe(mainHead);
    expect(gitIn(root, "log", "--format=%s", RECORDS_BRANCH).split("\n")).toEqual(["records: migrate", "devkit records"]);
    expect(() => gitIn(root, "merge-base", "main", RECORDS_BRANCH)).toThrow();
    expect(commitRecords(b)).toMatchObject({ committed: false, files: 0 });
    expect(initRecords(b)).toMatchObject({ created: false });

    // pushed with the repo: a clone checks out origin's records branch
    const clone = fs.mkdtempSync(path.join(path.dirname(root), "devkit-clone-"));
    gitIn(clone, "clone", "-q", root, ".");
    expect(initRecords(buildWorkspace(clone))).toMatchObject({ created: true });
    expect(read(clone, ".devkit/records/chat/director.yaml")).toContain("agent: director");

    // never on another branch
    gitIn(path.join(root, ".devkit/records"), "checkout", "-q", "-b", "other");
    write(root, ".devkit/records/x.txt", "x");
    expect(() => commitRecords(buildWorkspace(root))).toThrow(/not devkit\/records/);
    expect(gitIn(root, "rev-parse", "main")).toBe(mainHead);
  });
  it("ENG-TC-137 the first record write creates the records worktree; outside git the records stay a plain folder", () => {
    const root = gitRepo();
    postAgent(buildWorkspace(root), { id: "w1" });
    expect(fs.existsSync(path.join(root, ".devkit/records/.git"))).toBe(true);
    expect(gitIn(root, "branch", "--list", RECORDS_BRANCH)).toContain(RECORDS_BRANCH);
    expect(gitIn(root, "status", "--porcelain")).toBe("?? .gitignore"); // .devkit/ was not ignored yet: init added it
    expect(read(root, ".gitignore")).toBe("/.devkit/\n");
    const plain = tempCopy();
    postChat(buildWorkspace(plain), "director", { from: "human", text: "hi" });
    expect(fs.existsSync(path.join(plain, ".devkit/records/chat/director.yaml"))).toBe(true);
    expect(() => initRecords(buildWorkspace(plain))).toThrow(/not a git repository/);
    expect(() => commitRecords(buildWorkspace(plain))).toThrow(/records init/);
    expect(recordsDir(buildWorkspace(plain), "plat")).toBe(path.join(plain, ".devkit/records")); // a repo with no .git of its own
    expect(() => recordsDir(buildWorkspace(plain), "nope")).toThrow(/unknown repo/);
  });
});

describe("docs tree (DOC-14, WI-0069)", () => {
  it("ENG-TC-140 create, rename, move and remove groups and docs; ids pinned; bad ops refused", () => {
    const root = tempCopy();
    write(root, "plat/guide.md", "# Guide\n");
    write(root, "top.md", "# Top\n");
    const b = () => buildWorkspace(root);
    const ws = { tree: "workspace" } as const;
    expect(editDocsTree(b(), { ...ws, op: "create", title: "Development" })).toEqual({ tree: "workspace", file: "docs.tree.yaml", group: "development" });
    editDocsTree(b(), { ...ws, op: "create", title: "Test", parent: "development" });
    editDocsTree(b(), { ...ws, op: "create", title: "Build", parent: "development", index: 0 });
    editDocsTree(b(), { ...ws, op: "move", doc: "plat/README.md", parent: "test" });
    editDocsTree(b(), { ...ws, op: "move", doc: "plat/guide.md", parent: "build" });
    expect(editDocsTree(b(), { ...ws, op: "rename", group: "development", title: "Dev work" }).group).toBe("development");
    expect(YAML.parse(read(root, "docs.tree.yaml"))).toEqual({ devkit: 1, items: [{ group: "Dev work", id: "development", items: [
      { group: "Build", id: "build", items: [{ doc: "plat/guide.md" }] }, { group: "Test", id: "test", items: [{ doc: "plat/README.md" }] }] }] });
    const top = () => b().model.docs;
    const unsorted = () => (top().at(-1) as { children: { path?: string }[] }).children.map((c) => c.path);
    expect(unsorted()).not.toContain("plat/README.md");
    // reorder; a group never moves into itself or its own child
    editDocsTree(b(), { ...ws, op: "move", group: "test", parent: "development", index: 0 });
    expect(() => editDocsTree(b(), { ...ws, op: "move", group: "development", parent: "test" })).toThrow(/into itself/);
    expect(() => editDocsTree(b(), { ...ws, op: "move", group: "development", parent: "development" })).toThrow(/into itself/);
    // a removed group's entries take its place; a removed doc goes back to Unsorted
    editDocsTree(b(), { ...ws, op: "remove", group: "build" });
    expect(top()[0]).toMatchObject({ id: "development", children: [{ id: "test" }, { kind: "doc", path: "plat/guide.md" }] });
    editDocsTree(b(), { ...ws, op: "remove", doc: "plat/README.md" });
    expect(unsorted()).toContain("plat/README.md");
    // a hand-written group without id gets it pinned on the next write, so a rename keeps it
    write(root, "docs.tree.yaml", "devkit: 1\nitems:\n  - group: Guides\n");
    editDocsTree(b(), { ...ws, op: "rename", group: "guides", title: "How-to" });
    expect(YAML.parse(read(root, "docs.tree.yaml")).items).toEqual([{ group: "How-to", id: "guides" }]);
    expect(editDocsTree(b(), { ...ws, op: "create", title: "How to!" }).group).toBe("how-to");
    expect(editDocsTree(b(), { ...ws, op: "create", title: "Guides" }).group).toBe("guides-2");
    // a repo tree: created on first use, holds only that repo's docs, paths relative to the repo
    expect(editDocsTree(b(), { tree: "plat", op: "move", doc: "plat/guide.md" }).file).toBe("plat/docs.tree.yaml");
    expect(YAML.parse(read(root, "plat/docs.tree.yaml"))).toEqual({ devkit: 1, items: [{ doc: "guide.md" }] });
    for (const [op, msg] of [
      [{ tree: "ghost", op: "create", title: "X" }, /no tree 'ghost'/],
      [{ tree: "plat", op: "move", doc: "top.md" }, /outside the tree's dir/],
      [{ ...ws, op: "move", doc: "plat/nope.md" }, /file not found/],
      [{ ...ws, op: "move", doc: "plat/module.yaml" }, /not a markdown file/],
      [{ ...ws, op: "move", doc: "/etc/passwd.md" }, /not a workspace-relative path/],
      [{ ...ws, op: "remove", doc: "top.md" }, /not placed/],
      [{ ...ws, op: "rename", group: "nope", title: "X" }, /no group 'nope'/],
      [{ ...ws, op: "create", title: "  " }, /needs a `title`/],
      [{ ...ws, op: "create", title: "x".repeat(201) }, /over 200/],
      [{ ...ws, op: "move", group: "guides", doc: "top.md" }, /not both/],
      [{ ...ws, op: "explode" }, /op must be/],
    ] as [Parameters<typeof editDocsTree>[1], RegExp][]) expect(() => editDocsTree(b(), op), JSON.stringify(op)).toThrow(msg);
    write(root, "docs.tree.yaml", "items: [\n");
    const before = read(root, "docs.tree.yaml");
    expect(() => editDocsTree(b(), { ...ws, op: "create", title: "X" })).toThrow(/not valid YAML/);
    expect(read(root, "docs.tree.yaml")).toBe(before); // a broken file is never replaced
  });
});

describe("autopilot state (WAY-22, WI-0074)", () => {
  it("ENG-TC-141 run status, active releases, open questions, owner's latest word, agents; written to the records dir", () => {
    const root = tempCopy();
    const at = (t: string) => new Date(`2026-12-20T${t}:00Z`);
    let b = buildWorkspace(root);
    let s = autopilotState(b, { now: at("10:00") });
    expect(s).toMatchObject({ devkit: 1, at: "2026-12-20T10:00:00.000Z", status: "waiting", owner: null, activity: null, finished: [], stale: [] });
    expect(s.releases).toEqual([{ id: "R-0.1.0", title: "First release", status: "locked", items: 2, done: 0, inProgress: ["WI-0001"], blocked: [] }]);
    expect(s.questions).toEqual([{ kind: "question", item: "WI-0001", entry: 1, at: "2026-12-10T11:00:00.000Z", text: "WI-0001: CRC-8 poly 0x31?" }]);
    postAgent(b, { id: "w1", item: "WI-0001", doing: "crc", now: at("09:50") });
    postAgent(b, { id: "w2", doing: "docs", now: at("09:30") });
    postAgent(b, { id: "w0", now: at("08:00") });
    postAgent(b, { id: "w0", state: "done", now: at("09:00") });
    s = autopilotState(b, { now: at("10:00") });
    expect(s).toMatchObject({ status: "running", stale: ["w2"], activity: { agent: "w1", at: "2026-12-20T09:50:00.000Z", doing: "crc" },
      finished: [{ id: "w0", at: "2026-12-20T09:00:00.000Z" }] });
    postChat(b, "director", { from: "human", text: "go on", now: at("10:10") });
    postChat(b, "director", { from: "agent", text: "on it", now: at("10:12") });
    s = autopilotState(b, { now: at("10:30") }); // every unfinished agent silent for 15 minutes
    expect(s).toMatchObject({ status: "stale", stale: ["w1", "w2"], owner: { at: "2026-12-20T10:10:00.000Z", what: "chat director#1" } });
    expect(s.summary).toBe("autopilot stale · R-0.1.0 1 in progress, 0 blocked · 1 open question · last: w1 40 min ago · stale: w1, w2");
    postAgent(b, { id: "w1", state: "done", now: at("10:31") });
    postAgent(b, { id: "w2", state: "done", now: at("10:32") });
    edit(root, "work/items/WI-0002.yaml", "status: planned", "status: blocked");
    edit(root, "work/items/WI-0001.yaml", "open: true", "open: false");
    b = buildWorkspace(root);
    s = autopilotState(b, { now: at("11:00") });
    expect(s).toMatchObject({ status: "waiting", questions: [], finished: [{ id: "w2" }, { id: "w1" }, { id: "w0" }] });
    expect(s.releases[0]!.blocked).toEqual(["WI-0002"]);
    edit(root, "work/items/WI-0002.yaml", "status: blocked", "status: planned");
    const w = writeAutopilotState(buildWorkspace(root), { now: at("11:00") });
    expect(w.file).toBe(path.join(root, ".devkit", "records", "autopilot", "state.json"));
    expect(autopilotFile(b)).toBe(w.file);
    expect(w.state.status).toBe("idle");
    expect(JSON.parse(read(root, ".devkit/records/autopilot/state.json"))).toEqual(w.state);
  });
});

describe("run-checks requests (WI-0076)", () => {
  it("ENG-TC-142 queues one request at a time, the director reports it, the feed shows the last result", () => {
    const root = tempCopy();
    const b = buildWorkspace(root);
    expect(checksFeed(b)).toMatchObject({ pending: [], last: null });
    expect(() => requestChecks(b, { module: "nope" })).toThrow(/unknown module/);
    expect(() => requestChecks(b, { module: "plat.drv", facet: "nope" })).toThrow(/unknown facet/);
    const one = requestChecks(b, { module: "plat.drv", facet: "runtime", now: new Date("2026-12-24T10:00:00Z") });
    expect(one).toMatchObject({ queued: true, request: { id: expect.stringMatching(/^CR-20261224-[0-9a-f]{4}$/), by: "human", status: "pending", module: "plat.drv", facet: "runtime" } });
    expect(fs.existsSync(path.join(checksDir(b), `${one.request.id}.yaml`))).toBe(true);
    expect(checksDir(b).startsWith(recordsDir(b))).toBe(true);
    // asking again while one waits gives the same request, never a second
    expect(requestChecks(b)).toMatchObject({ queued: false, request: { id: one.request.id } });
    expect(listChecks(b, "pending")).toHaveLength(1);
    expect(() => finishChecks(b, { id: one.request.id, result: "ok" })).toThrow(/pass or fail/);
    expect(() => finishChecks(b, { id: "CR-20261224-zzzz", result: "pass" })).toThrow(/no checks request/);
    expect(() => finishChecks(b, { id: "../../x", result: "pass" })).toThrow(/no checks request/);
    expect(() => finishChecks(b, { id: one.request.id, result: "pass", summary: "x".repeat(20_001) })).toThrow(/over/);
    const done = finishChecks(b, { id: one.request.id, result: "fail", summary: "engine tests: 1 failed", now: new Date("2026-12-24T10:05:00Z") });
    expect(done).toMatchObject({ status: "done", done: { by: "agent", result: "fail", summary: "engine tests: 1 failed", at: "2026-12-24T10:05:00.000Z" } });
    expect(() => finishChecks(b, { id: one.request.id, result: "pass" })).toThrow(/already reported/);
    const two = requestChecks(b, { now: new Date("2026-12-24T11:00:00Z") });
    expect(two.queued).toBe(true);
    finishChecks(b, { id: two.request.id, result: "pass", by: "agent:director", now: new Date("2026-12-24T11:02:00Z") });
    expect(checksFeed(b)).toMatchObject({ pending: [], last: { id: two.request.id, done: { result: "pass", by: "agent:director" } } });
  });
});

describe("the user's API key (WI-0079)", () => {
  const FAKE = "sk-ant-fake-key-for-tests-0000wxyz"; // a fake, never a real key
  it("ENG-TC-143 stores the key only in the data dir, mode 0600, shows only its last 4, never quotes it", () => {
    const root = tempCopy();
    expect(secretsStatus(root)).toEqual({ anthropicKey: false });
    for (const bad of ["", "not-a-key", "sk-ant-short", `sk-ant-${"a".repeat(20)} x`, `sk-ant-${"a".repeat(20)}\n`.repeat(2), 42]) {
      let msg = "";
      try { setAnthropicKey(root, bad); } catch (e) { msg = (e as Error).message; }
      expect(msg).toMatch(/not an Anthropic API key/);
      if (typeof bad === "string" && bad) expect(msg).not.toContain(bad.trim());
    }
    expect(setAnthropicKey(root, `  ${FAKE}\n`)).toEqual({ anthropicKey: true, last4: "wxyz" });
    const file = secretsFile(root);
    expect(file).toBe(path.join(root, ".devkit/secrets.json"));
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(anthropicKey(root)).toBe(FAKE);
    // replace, then remove
    expect(setAnthropicKey(root, FAKE.replace("wxyz", "abcd")).last4).toBe("abcd");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    // nothing outside the data dir holds it: not the model, not the records
    const b = buildWorkspace(root);
    expect(JSON.stringify(b.model)).not.toContain("sk-ant-");
    expect(removeAnthropicKey(root)).toBe(true);
    expect(removeAnthropicKey(root)).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
    expect(secretsStatus(root)).toEqual({ anthropicKey: false });
    // a broken file is an error that quotes nothing of it
    fs.writeFileSync(file, `{"anthropicKey": {"key": "${FAKE}"`);
    expect(() => secretsStatus(root)).toThrow(/broken/);
    try { secretsStatus(root); } catch (e) { expect((e as Error).message).not.toContain("sk-ant"); }
  });

  it("ENG-TC-143 refuses a data dir inside a git work tree that does not ignore it", () => {
    const root = tempCopy();
    execFileSync("git", ["init", "-q"], { cwd: root });
    expect(() => setAnthropicKey(root, FAKE)).toThrow(/not ignored by git/);
    expect(fs.existsSync(secretsFile(root))).toBe(false);
    fs.writeFileSync(path.join(root, ".gitignore"), "/.devkit/\n");
    expect(setAnthropicKey(root, FAKE).anthropicKey).toBe(true);
  });
});
