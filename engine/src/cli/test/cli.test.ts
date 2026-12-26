import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ENGINE_DIR, makeGitRepo, read, tempCopy } from "../../../test/helpers.ts";
import { parseArgs } from "../index.ts";

const facet = (root: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [path.join(ENGINE_DIR, "bin/devkit.mjs"), ...args, "--root", root], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

describe("cli", () => {
  it("ENG-TC-201 parses flags", () => {
    expect(parseArgs(["verify", "plat.drv", "--env", "host", "--force", "-o", "x", "--by=human:a"])).toEqual({
      _: ["verify", "plat.drv"], flags: { env: "host", force: true, o: "x", by: "human:a" } });
  });

  it("ENG-TC-201 validate, status, verify twice, attest, approve, lock, export", () => {
    const root = tempCopy();
    expect(facet(root, "validate")).toMatchObject({ code: 0 });
    const st = facet(root, "status");
    expect(st.out).toMatch(/plat\.drv\s+platform\s+unverified\s+[0-9a-f]{12}\s+host=unverified hw:bench=unverified/);
    let v = facet(root, "verify", "--all");
    expect(v.code).toBe(0);
    expect(v.out).toContain("plat.drv [host] PASS  2/2 cases pass");
    expect(v.out).toContain("plat.drv [hw:bench] manual");
    v = facet(root, "verify", "--all");
    expect(v.out).toContain("plat.drv [host] skipped (unchanged)");
    expect(facet(root, "verify", "plat.drv", "--attest", "hw:bench", "--by", "bench", "--result", "pass").code).toBe(0);
    expect(facet(root, "status").out).toMatch(/plat\.drv\s+platform\s+verified/);
    expect(facet(root, "verify", "plat.drv", "--env", "hw:bench", "--attest", "fail", "--by", "bench", "--note", "no reading").out)
      .toContain("recorded plat.drv [hw:bench] fail");
    expect(facet(root, "status").out).toMatch(/plat\.drv\s+platform\s+failed/);
    expect(facet(root, "verify", "plat.drv", "--attest", "hw:bench", "--by", "bench", "--result", "pass").code).toBe(0);
    expect(facet(root, "lock", "--all").out).toContain("same    plat.drv");
    const out = path.join(root, "out/model.json");
    expect(facet(root, "export", "-o", out).code).toBe(0);
    const model = JSON.parse(read(root, "out/model.json"));
    expect(model.modules["plat.drv"].status).toBe("verified");
    fs.writeFileSync(path.join(root, "plat/drv/test/FAIL"), "");
    expect(facet(root, "verify", "plat.drv", "--force").code).toBe(1);
    expect(facet(root, "validate").code).toBe(0); // a failed test is status, not a diagnostic
    expect(facet(root, "bogus").code).toBe(2);
    expect(facet(root, "approve", "plat.drv").code).toBe(2);
  });

  it("ENG-TC-208 approve refuses; an attestation is recorded as the agent's, never a human's", () => {
    const root = tempCopy();
    const a = facet(root, "approve", "plat.drv", "--node", "runtime#cmd", "--by", "human:dev");
    expect(a.code).toBe(2);
    expect(a.out).toMatch(/only the owner approves, on the hub with the passcode/);
    expect(fs.existsSync(path.join(root, ".devkit/reviews.json"))).toBe(false);
    const t = facet(root, "verify", "plat.drv", "--attest", "hw:bench", "--by", "bench", "--result", "pass");
    expect(t).toMatchObject({ code: 0 });
    expect(t.out).toContain("recorded plat.drv [hw:bench] pass by agent:bench");
    const h = facet(root, "verify", "plat.drv", "--attest", "hw:bench", "--by", "human:dev", "--result", "pass");
    expect(h.code).toBe(2);
    expect(h.out).toMatch(/claims a human/);
  });
});

describe("cli version", () => {
  it("ENG-TC-202 lists, sets and bumps repo versions", () => {
    const root = tempCopy();
    expect(facet(root, "version").out).toMatch(/plat\s+-\s+-/);
    expect(facet(root, "version", "plat", "set", "0.1.0", "--by", "human:dev").out).toContain("plat 0.1.0  (wrote plat/work/versions/0.1.0.json)");
    expect(facet(root, "version", "plat").out).toMatch(/plat\s+0\.1\.0\s+unchanged/);
    expect(facet(root, "version", "plat", "bump", "patch").out).toContain("plat 0.1.0 -> 0.1.1");
    fs.appendFileSync(path.join(root, "plat/README.md"), "\nmore\n");
    expect(facet(root, "version").out).toMatch(/plat\s+0\.1\.1\s+1 changed: plat/);
    expect(facet(root, "version", "prod").out).toMatch(/prod\s+-\s+-/);
    expect(facet(root, "version", "plat", "bump", "huge").code).toBe(2);
    expect(facet(root, "version", "nope").code).toBe(2);
    expect(facet(root, "version", "plat", "set").code).toBe(2);
    expect(facet(root, "validate").code).toBe(0);
  });
});

describe("cli site and import", () => {
  it("ENG-TC-203 site writes the static package; import refuses bad input", () => {
    const root = tempCopy();
    const t = path.join(root, "t.html");
    fs.writeFileSync(t, "<html><head></head><body></body></html>");
    expect(facet(root, "site", "--template", t, "-o", path.join(root, "out")).out).toContain("(workspace, 7 modules)");
    expect(fs.existsSync(path.join(root, "out/index.html"))).toBe(true);
    expect(facet(root, "site", "prod", "--template", t).code).toBe(0);
    expect(fs.existsSync(path.join(root, "prod/build/site/index.html"))).toBe(true);
    expect(facet(root, "site", "--all", "--template", t, "-o", path.join(root, "all")).code).toBe(0);
    expect(fs.readdirSync(path.join(root, "all")).sort()).toEqual(["plat", "prod"]);
    expect(facet(root, "site", "--template", path.join(root, "missing.html")).code).toBe(2);
    expect(facet(root, "import").code).toBe(2);
    const bad = facet(root, "import", "https://u:p@example.com/x.git");
    expect(bad.code).toBe(2);
    expect(bad.out).toMatch(/credentials/);
    expect(read(root, "devkit.workspace.yaml")).not.toContain("example.com");
    const url = makeGitRepo("ext");
    expect(facet(root, "import", url).out).toMatch(/file: URLs are refused/); // a local path only on request
    expect(facet(root, "import", url, "--allow-file").out).toContain("imported ext (main) into repos/ext");
  });
});

describe("cli report", () => {
  it("ENG-TC-204 report writes the release report beside the release; exit 1 while not ready", () => {
    const root = tempCopy();
    const r = facet(root, "report", "R-0.1.0");
    expect(r.code).toBe(1);
    expect(r.out).toContain("wrote work/reports/R-0.1.0.md (+ .json)");
    expect(read(root, "work/reports/R-0.1.0.md")).toContain("# Release report — R-0.1.0");
    expect(JSON.parse(read(root, "work/reports/R-0.1.0.json")).release.id).toBe("R-0.1.0");
    const j = facet(root, "report", "R-0.1.0", "--json");
    expect(JSON.parse(j.out).modules.length).toBe(6);
    expect(facet(root, "report").code).toBe(2);
    expect(facet(root, "report", "R-9").code).toBe(2);
    expect(facet(root, "validate").code).toBe(0); // reports are never hashed or validated as work files
  });
});

describe("cli agent", () => {
  it("ENG-TC-205 agent start, status, done and list", () => {
    const root = tempCopy();
    expect(facet(root, "agent", "start", "w1", "--role", "builder", "--item", "WI-0001", "--doing", "CRC").out).toContain("w1 running on WI-0001 (R-0.1.0): CRC");
    expect(facet(root, "agent", "status", "w1", "--state", "waiting", "--doing", "on review").out).toContain("w1 waiting");
    const l = facet(root, "agent");
    expect(l.out).toMatch(/w1\s+builder\s+waiting\s+WI-0001\s+R-0\.1\.0/);
    expect(l.out).toContain("release R-0.1.0 (locked): 0/2 items done");
    expect(facet(root, "agent", "done", "w1").out).toContain("w1 done");
    expect(JSON.parse(facet(root, "agent", "list", "--json").out).agents[0].state).toBe("done");
    expect(facet(root, "agent", "start").code).toBe(2);
    expect(facet(root, "agent", "status", "w1", "--state", "zzz").code).toBe(2);
  });
});

describe("tooling (WI-0040)", () => {
  it("ENG-TC-206 node:util argument parsing refuses unknown options; the boundary check finds a crossing", () => {
    expect(parseArgs(["lock", "--all", "--root=/x"])).toEqual({ _: ["lock"], flags: { all: true, root: "/x" } });
    expect(() => parseArgs(["status", "--bogus"])).toThrow(/bogus/);
    const root = tempCopy();
    expect(facet(root, "status", "--bogus").code).toBe(2);
    const fake = fs.mkdtempSync(path.join(path.dirname(root), "devkit-bound-"));
    const w = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(fake, rel)), { recursive: true }); fs.writeFileSync(path.join(fake, rel), text); };
    w("engine/src/core/a.ts", 'import { x } from "../write/b.ts";\nimport type { Y } from "./c.ts";\n');
    w("engine/src/write/b.ts", 'import { a } from "../core/a.ts";\nexport const x = 1;\n');
    w("engine/src/cli/z.ts", 'const s = await import("../server/s.ts");\n');
    w("viewer/src/v.tsx", 'import { m } from "../../engine/src/core/model.ts";\n');
    w("vscode/src/x.ts", 'import { m } from "../../viewer/src/lib/model.ts";\nimport fs from "node:fs";\nimport type { Model } from "../../contract/index.ts";\n');
    const check = (env: Record<string, string>) => spawnSync(process.execPath, [path.join(ENGINE_DIR, "scripts/check-boundaries.mjs")], { encoding: "utf8", env: { ...process.env, ...env } });
    const bad = check({ DEVKIT_CHECK_ROOT: fake });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain("engine/src/core/a.ts: core may not import write");
    expect(bad.stdout).toContain("viewer/src/v.tsx: the viewer may not import engine source");
    expect(bad.stdout).toContain("vscode/src/x.ts: the VS Code extension may not import viewer source");
    expect(bad.stdout).toContain("vscode/src/x.ts: the VS Code extension must stay web-compatible, no Node module (node:fs)");
    expect(bad.stdout).not.toContain("contract/index.ts");
    expect(bad.stdout).not.toContain("cli/z.ts");
    expect(bad.stdout).not.toContain("engine/src/write/b.ts:"); // write may import core
    expect(check({}).stdout).toContain("import boundaries: ok"); // the real dev kit
    // a reproducible export (the viewer fixture is one): fixed clock, no machine paths
    const out = path.join(root, "m.json");
    expect(facet(root, "export", "-o", out, "--now", "2026-01-01T00:00:00Z").code).toBe(0);
    const m = JSON.parse(fs.readFileSync(out, "utf8"));
    expect(m.generatedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(JSON.stringify(m)).not.toContain(path.dirname(root));
    expect(facet(root, "export", "-o", out, "--now", "soon").code).toBe(2);
    const fx = spawnSync(process.execPath, [path.join(ENGINE_DIR, "scripts/viewer-fixture.mjs"), "--check"], { encoding: "utf8" });
    expect(fx.stdout).toContain("viewer fixture: up to date");
  });
});

describe("cli chat (WI-0018)", () => {
  it("ENG-TC-207 chat list, show and post", () => {
    const root = tempCopy();
    expect(facet(root, "chat", "director", "post", "Working", "on", "WI-0001", "--item", "WI-0001").out).toContain("#1 agent -> director: Working on WI-0001");
    expect(facet(root, "chat", "director", "post", "ok", "--as", "human").out).toContain("#2 human -> director: ok");
    expect(facet(root, "chat").out).toMatch(/director\s+2\s+0\s+1\s+human: ok/);
    const show = facet(root, "chat", "director");
    expect(show.out).toMatch(/#1 .* agent \[WI-0001\]: Working on WI-0001/);
    expect(JSON.parse(facet(root, "chat", "director", "--json").out).messages).toHaveLength(2);
    expect(facet(root, "chat", "director", "post").code).toBe(2);
  });
});

describe("cli records (WI-0054)", () => {
  it("ENG-TC-209 records init, migrate, commit", () => {
    const root = tempCopy();
    const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
    const git = (...a: string[]) => spawnSync("git", a, { cwd: root, encoding: "utf8", env });
    git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "source");
    fs.mkdirSync(path.join(root, "work/chat"), { recursive: true });
    fs.writeFileSync(path.join(root, "work/chat/director.yaml"), "devkit: 1\nagent: director\nmessages: []\nread: { human: 0, agent: 0 }\n");
    expect(facet(root, "records", "migrate", "--dry-run").out).toContain("would move work/chat/director.yaml");
    expect(facet(root, "records", "migrate").out).toContain("1 file(s) moved to .devkit/records, 0 kept");
    expect(facet(root, "records", "init").out).toContain("already set up: .devkit/records on devkit/records");
    expect(facet(root, "records", "commit", "-m", "first").out).toContain("committed 1 file(s) to devkit/records");
    expect(facet(root, "records", "commit").out).toContain("nothing to commit");
    expect(git("log", "-1", "--format=%s", "devkit/records").stdout.trim()).toBe("first");
    expect(facet(root, "records", "bogus").code).toBe(2);
  });

  it("ENG-TC-210 autopilot state prints one line or the JSON; the watchdog wakes once per reason, else prints nothing", () => {
    const root = tempCopy();
    const r = facet(root, "autopilot", "state");
    expect(r).toMatchObject({ code: 0 });
    expect(r.out.trim()).toMatch(/^autopilot waiting · R-0\.1\.0 1 in progress, 0 blocked · 1 open question · last: no agent · stale: none$/);
    const file = path.join(root, ".devkit/records/autopilot/state.json");
    expect(JSON.parse(facet(root, "autopilot", "state", "--json").out)).toEqual(JSON.parse(fs.readFileSync(file, "utf8")));
    expect(facet(root, "autopilot", "bogus").code).toBe(2);
    // the watchdog reads only the file (no refresh here); each change of the state is a reason once
    const dog = (...a: string[]) => spawnSync("bash", [path.join(ENGINE_DIR, "../tools/watchdog.sh"), "--no-refresh", "--state", file, ...a], { encoding: "utf8" });
    const put = (patch: object) => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), ...patch }));
    expect(dog()).toMatchObject({ status: 0, stdout: "" }); // first check: records what it sees
    expect(fs.existsSync(path.join(root, ".devkit/records/autopilot/watchdog.seen.json"))).toBe(true);
    expect(dog().stdout).toBe("");
    put({ owner: { at: "2026-12-20T10:00:00.000Z", what: "WI-0001 answer" } });
    expect(dog().stdout).toMatch(/^wake: answer arrived \(WI-0001 answer\) · autopilot waiting/);
    expect(dog().stdout).toBe("");
    put({ finished: [{ id: "w1", at: "2026-12-20T10:05:00.000Z" }] });
    expect(dog("--every", "1")).toMatchObject({ status: 0, stdout: expect.stringMatching(/^wake: agent finished \(w1\) · /) }); // a wake ends the loop
    put({ status: "stale", stale: ["w2"], owner: { at: "2026-12-20T10:20:00.000Z", what: "chat director#4" } });
    expect(dog().stdout.trim()).toMatch(/^wake: answer arrived \(chat director#4\); run stale \(w2 silent 15 min\) · /);
    expect(dog().stdout).toBe(""); // still stale: woken once
    expect(dog("--bogus").status).toBe(2);
    fs.rmSync(file);
    expect(dog()).toMatchObject({ status: 2, stderr: expect.stringContaining("no state file") });
  });
});

describe("cli: run checks and secrets (WI-0076, WI-0079)", () => {
  /** Like `facet`, with --root first: after `--` every word belongs to the command being run. */
  const run = (root: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [path.join(ENGINE_DIR, "bin/devkit.mjs"), "--root", root, ...args], { encoding: "utf8" });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };

  it("ENG-TC-211 checks pending lists the owner's requests; checks done reports one", async () => {
    const root = tempCopy();
    expect(run(root, "checks", "pending")).toMatchObject({ code: 0, stdout: "no checks requested\n" });
    const { buildWorkspace } = await import("../../core/model.ts");
    const { requestChecks } = await import("../../write/checks.ts");
    const { request } = requestChecks(buildWorkspace(root), { module: "plat.drv" });
    expect(run(root, "checks", "pending").stdout).toContain(`${request.id} ${request.at} from plat.drv`);
    expect(JSON.parse(run(root, "checks", "pending", "--json").stdout)).toMatchObject([{ id: request.id, status: "pending" }]);
    expect(run(root, "checks", "done", request.id, "--result", "maybe")).toMatchObject({ code: 2 });
    expect(run(root, "checks", "done", request.id, "--result", "pass", "--summary", "all checks passed")).toMatchObject({ code: 0, stdout: `${request.id} done: pass · all checks passed\n` });
    expect(run(root, "checks", "done", request.id, "--result", "pass").code).toBe(2); // already reported
    expect(run(root, "checks", "pending").stdout).toBe("no checks requested\n");
    expect(run(root, "checks", "nope").code).toBe(2);
  });

  it("ENG-TC-212 secrets env says only by its exit code; secrets exec hands the key to the command's environment", async () => {
    const FAKE = "sk-ant-fake-key-for-tests-0000wxyz"; // a fake, never a real key
    const root = tempCopy();
    expect(run(root, "secrets", "env")).toEqual({ code: 1, stdout: "", stderr: "" });
    const none = run(root, "secrets", "exec", "--", process.execPath, "-e", "0");
    expect(none.code).toBe(1);
    expect(none.stderr).toContain("no Anthropic API key");
    const { setAnthropicKey } = await import("../../write/secrets.ts");
    setAnthropicKey(root, FAKE);
    expect(run(root, "secrets", "env")).toEqual({ code: 0, stdout: "", stderr: "" });
    // the child sees the key; the CLI itself prints nothing of it; the child's exit code is passed on
    const probe = `process.stdout.write(process.env.ANTHROPIC_API_KEY === ${JSON.stringify(FAKE)} ? "has key" : "no key"); process.exit(3)`;
    const r = run(root, "secrets", "exec", "--", process.execPath, "-e", probe);
    expect(r).toEqual({ code: 3, stdout: "has key", stderr: "" });
    expect(run(root, "secrets", "exec", "--", "/no/such/command").code).toBe(127);
    expect(run(root, "secrets", "show").code).toBe(2);
    expect(run(root, "secrets").stderr).not.toContain(FAKE);
  });
});
