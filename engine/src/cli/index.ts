// `devkit <command>` — the human front door. Thin: parses args and calls core/ and write/.
import fs from "node:fs";
import { parseArgs as nodeParseArgs, type ParseArgsConfig } from "node:util";
import path from "node:path";
import { releaseFile, reposOf } from "../core/access.ts";
import { findWorkspaceRoot } from "../core/loader.ts";
import { buildWorkspace, type Built } from "../core/model.ts";
import type { Diagnostic } from "../core/types.ts";
import { WriteError } from "../write/files.ts";
import { writeLock } from "../write/lock.ts";
import { attest, verifyModule } from "../write/verify.ts";
import { changedSinceVersion, findRepo, recordVersion } from "../write/version.ts";
import { importRepo } from "../write/importrepo.ts";
import { writeSite } from "../write/site.ts";
import { buildReport, renderReport } from "../core/report.ts";
import { agentsFeed, beatAgent, logAgent, postAgent, type ActivityKind, type AgentState } from "../write/agents.ts";
import { listChats, postChat, readChat, type ChatFrom } from "../write/chat.ts";
import { json as toJson, safeWrite, writeAtomic } from "../write/files.ts";
import { commitRecords, initRecords, migrateRecords, RECORDS_BRANCH } from "../write/records.ts";
import { writeAutopilotState } from "../write/autopilot.ts";
import { finishChecks, listChecks } from "../write/checks.ts";
import { anthropicKey } from "../write/secrets.ts";
import { spawnSync } from "node:child_process";

const HELP = `devkit — turn module files into a navigable model

usage: devkit <command> [options]      (workspace = --root <dir> or nearest devkit.workspace.yaml)

  validate [--json]                         print diagnostics; exit 1 on any error
  lock <moduleId> | --all                   (re)write module.lock.json
  status                                    module, layer, status, hash, per-env status
  verify <moduleId> | --all [--env E] [--force] [--verbose]
                                            run non-manual verify envs; unchanged => skipped
  verify <moduleId> --attest <env> --by <name> --result pass|fail [--summary "..."]
  verify <moduleId> --env <env> --attest pass|fail --by <name> [--note "..."]
                                            record a manual env result, as agent:<name> (never a human's)
  approve ...                               refused: the owner approves on the hub, with the passcode
  version [<repo>]                          repo version(s) and modules changed since its manifest
  version <repo> bump patch|minor|major [--by <name>]
  version <repo> set <MAJOR.MINOR.PATCH> [--by <name>]
                                            write version: to the repo module.yaml + a version manifest
  site [<repo> | --all] [-o <dir>] [--template <index.html>]
                                            static hub package (index.html + model.json), opens with no server;
                                            default <repo>/build/site (workspace: build/site)
  import <url> [--id <id>] [--path <dir>] [--branch main] [--allow-file]
                                            clone a repo with its submodules into the workspace and add it
  report <release> [-o <dir>] [--json]      release report (TST-12): every module, its key, result and evidence;
                                            writes <work>/reports/<release>.md + .json; exit 1 if not ready
  agent start <id> [--role r] [--item WI-n] [--release R-x] [--doing "..."]
  agent status <id> [--doing "..."] [--state running|waiting|done] [--item WI-n]
  agent done <id> [--doing "..."]          live agent status for the hub (SPEC §4.5, WRK-14)
  agent log <id> "<text>" [--kind step|read|run|spawn|done]   live activity line (last 200 kept)
  agent beat <id>                           heartbeat: refresh updated only (online = updated in the last 90 s)
  agent [list] [--json]                     every agent, its item, release, doing, state, last report
  chat [list] | chat <agent> [--json] | chat <agent> post "<text>" [--item WI-n] [--as agent|human]
                                            the hub's chat with an agent (SPEC §4.6); post defaults to --as agent
  records init [<repo>]                     records branch (devkit/records) checked out at <repo>/.devkit/records (LAY-12)
  records commit [<repo>] [-m "<message>"]  commit the records worktree, on the records branch only (never on main)
  records migrate [--dry-run]               move work/chat, work/agents, work/inbox into the records dir
  autopilot state [--json]                  write <records dir>/autopilot/state.json (run, releases, questions, agents)
                                            and print its one-line summary; tools/watchdog.sh reads it (WAY-22)
  checks pending [--json]                   run-checks requests the owner made on the hub, oldest first (SPEC §4.12)
  checks done <id> --result pass|fail [--summary "..."] [--by <name>]
                                            report a run of tools/check.sh; the hub shows the last result
  secrets env                               exit 0 when an Anthropic API key is set on the hub, else 1; prints nothing
  secrets exec -- <command> [args...]       run <command> with ANTHROPIC_API_KEY set from the key (never printed);
                                            exits with its code; 1 when no key is set (SPEC §4.13)
  export -o <file> [--now <iso>]            write model.json (--now fixes generatedAt, for reproducible files)
  serve [--port 4477] [--host 127.0.0.1] [--viewer <dist>] [--allow-origin <origin>,...] [--allow-host <name>,...]
                                            HTTP API (+ static viewer); browsers only from its own origin
        [--editor-url <url>] [--editor-token-file <file>]   where "Open in editor" goes (openvscode-server)
  mcp                                       MCP server over stdio
`;

type Args = { _: string[]; flags: Record<string, string | true> };
const BOOL = ["all", "force", "all-nodes", "help", "json", "verbose", "allow-file", "dry-run"] as const;
const STRING = ["root", "kind", "env", "attest", "by", "result", "summary", "note", "node", "port", "host", "viewer", "out", "template",
  "id", "path", "branch", "role", "item", "release", "doing", "state", "as", "allow-origin", "allow-host", "now", "editor-url", "editor-token-file", "message"] as const;
const OPTIONS: ParseArgsConfig["options"] = {
  ...Object.fromEntries(BOOL.map((k) => [k, { type: "boolean" as const }])),
  ...Object.fromEntries(STRING.map((k) => [k, { type: "string" as const }])),
  o: { type: "string", short: "o" }, message: { type: "string", short: "m" }, help: { type: "boolean", short: "h" },
};

/** node:util parseArgs with the CLI's options; an unknown option is an error (exit 2), not a silent flag. */
export function parseArgs(argv: string[]): Args {
  let r: ReturnType<typeof nodeParseArgs>;
  try { r = nodeParseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true }); } catch (e) {
    throw new WriteError(`${(e as Error).message.split("\n")[0]!} (see: devkit help)`);
  }
  const flags: Record<string, string | true> = {};
  for (const [k, v] of Object.entries(r.values)) if (v !== undefined && v !== false) flags[k] = v === true ? true : String(v);
  return { _: [...r.positionals], flags };
}

const str = (v: string | true | undefined): string | undefined => (typeof v === "string" ? v : undefined);

function rootOf(args: Args): string {
  const r = str(args.flags.root);
  if (r) return path.resolve(r);
  const found = findWorkspaceRoot(process.cwd());
  if (!found) throw new WriteError("no devkit.workspace.yaml found here or above (use --root <dir>)");
  return found;
}

export function formatDiagnostic(d: Diagnostic): string {
  return `${d.level.toUpperCase().padEnd(5)} ${d.code.padEnd(30)} ${d.module ? `[${d.module}] ` : ""}${d.message}`;
}

function table(rows: string[][]): string {
  const w = (rows[0] ?? []).map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(w[i] ?? 0)).join("  ").trimEnd()).join("\n");
}

function moduleIds(b: Built, args: Args, cmd: string): string[] {
  if (args.flags.all) return Object.keys(b.model.modules).filter((id) => id !== "workspace");
  const id = args._[1];
  if (!id) throw new WriteError(`usage: devkit ${cmd} <moduleId> | --all`);
  if (!b.model.modules[id]) throw new WriteError(`unknown module '${id}'`);
  return [id];
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const cmd = args._[0];
  if (!cmd || args.flags.help || cmd === "help") { process.stdout.write(HELP); return 0; }
  const root = rootOf(args);

  switch (cmd) {
    case "validate": {
      const { model } = buildWorkspace(root);
      if (args.flags.json) { console.log(JSON.stringify(model.diagnostics, null, 2)); }
      else for (const d of model.diagnostics) console.log(formatDiagnostic(d));
      const n = (l: string) => model.diagnostics.filter((d) => d.level === l).length;
      if (!args.flags.json) console.log(`\n${Object.keys(model.modules).length} modules: ${n("error")} errors, ${n("warn")} warnings, ${n("info")} info`);
      return n("error") ? 1 : 0;
    }
    case "lock": {
      const b = buildWorkspace(root);
      for (const id of moduleIds(b, args, "lock")) console.log(`${writeLock(b, id) ? "wrote  " : "same   "} ${id}`);
      return 0;
    }
    case "status": {
      const { model } = buildWorkspace(root);
      const rows = [["MODULE", "LAYER", "STATUS", "HASH", "ENVS"]];
      for (const m of Object.values(model.modules))
        rows.push([m.id, m.layer, m.status, m.hash.slice(7, 19), m.verify.map((e) => `${e.env}=${e.status}${e.why?.length ? `(${e.why.join("; ")})` : ""}`).join(" ")]);
      console.log(table(rows));
      return 0;
    }
    case "verify": {
      const b = buildWorkspace(root);
      let attestEnv = str(args.flags.attest);
      let result = str(args.flags.result);
      // alias: `--env <env> --attest pass|fail [--note ".."]`
      if (attestEnv === "pass" || attestEnv === "fail") { result = attestEnv; attestEnv = str(args.flags.env); }
      if (attestEnv) {
        const id = moduleIds(b, args, "verify")[0]!;
        const rec = attest(b, id, attestEnv, {
          by: str(args.flags.by) ?? "", result: result as "pass" | "fail", summary: str(args.flags.summary) ?? str(args.flags.note),
        });
        console.log(`recorded ${id} [${attestEnv}] ${rec.result} by ${rec.by}`);
        return 0;
      }
      let failed = 0;
      for (const id of moduleIds(b, args, "verify")) {
        if (!b.model.modules[id]?.verify.length) continue;
        const outcomes = await verifyModule(b, id, {
          env: str(args.flags.env), force: !!args.flags.force,
          onOutput: args.flags.verbose ? (s) => process.stdout.write(s) : undefined,
        });
        for (const o of outcomes) {
          const what = o.outcome === "skipped" ? `skipped (${o.reason})` : o.outcome === "manual" ? `manual (${o.reason})`
            : o.outcome === "changed" ? `CHANGED  ${o.reason}`
            : `${o.outcome.toUpperCase()}  ${o.summary}${o.why?.length ? `  [ran: ${o.why.join("; ")}]` : ""}`;
          console.log(`${id} [${o.env}] ${what}`);
          if (o.outcome === "changed") failed++;
          if (o.outcome === "fail") {
            failed++;
            if (!args.flags.verbose && o.output) console.log(o.output.split("\n").slice(-25).map((l) => "    " + l).join("\n"));
          }
        }
      }
      return failed ? 1 : 0;
    }
    case "approve":
      // WAY-5, WAY-23: no CLI path records an approval; a shell is where agents run
      throw new WriteError("refused: only the owner approves, on the hub with the passcode (WAY-23); the CLI never approves");
    case "version": {
      const b = buildWorkspace(root);
      const [, repoId, action, arg] = args._;
      if (!action) {
        const repos = repoId ? [findRepo(b, repoId)] : reposOf(b).filter((r) => r.module);
        const rows = [["REPO", "VERSION", "SINCE MANIFEST"]];
        for (const r of repos) {
          const c = changedSinceVersion(b, r.id);
          rows.push([r.id, c.version ?? "-", !c.version ? "-" : !c.recorded ? "no manifest" : c.changed.length ? `${c.changed.length} changed: ${c.changed.join(", ")}` : "unchanged"]);
        }
        console.log(table(rows));
        return 0;
      }
      const by = str(args.flags.by);
      let res;
      if (action === "bump") res = recordVersion(b, repoId!, { bump: (arg ?? "") as "patch" }, { by });
      else if (action === "set") {
        if (!arg) throw new WriteError("usage: devkit version <repo> set <MAJOR.MINOR.PATCH>");
        res = recordVersion(b, repoId!, { set: arg }, { by });
      } else throw new WriteError(`usage: devkit version <repo> [bump patch|minor|major | set <x.y.z>]`);
      console.log(`${res.repo} ${res.previous ? `${res.previous} -> ` : ""}${res.version}  (wrote ${res.manifest})`);
      return 0;
    }
    case "site": {
      const b = buildWorkspace(root);
      const template = str(args.flags.template);
      const out = str(args.flags.o) ?? str(args.flags.out);
      if (args.flags.all) {
        if (out) for (const r of b.model.workspace.repos) console.log(siteLine(writeSite(b, { repo: r.id, out: path.join(out, r.id), template })));
        else for (const r of b.model.workspace.repos) console.log(siteLine(writeSite(b, { repo: r.id, template })));
        return 0;
      }
      console.log(siteLine(writeSite(b, { repo: args._[1], out, template })));
      return 0;
    }
    case "import": {
      const url = args._[1];
      if (!url) throw new WriteError("usage: devkit import <url> [--id <id>] [--path <dir>] [--branch main]");
      const r = await importRepo(buildWorkspace(root), { url, id: str(args.flags.id), path: str(args.flags.path), branch: str(args.flags.branch), allowFile: !!args.flags["allow-file"] });
      console.log(`imported ${r.id} (${r.branch}) into ${r.path}: ${r.modules} modules, ${r.errors} errors (run: devkit validate)`);
      return r.errors ? 1 : 0;
    }
    case "report": {
      const b = buildWorkspace(root);
      const id = args._[1];
      if (!id) throw new WriteError("usage: devkit report <release> [-o <dir>] [--json]");
      const rel = releaseFile(b, id);
      if (!rel) throw new WriteError(`unknown release '${id}'`);
      const r = buildReport(b.model, id);
      if (args.flags.json) { console.log(JSON.stringify(r, null, 2)); return r.ready ? 0 : 1; }
      const dir = path.resolve(str(args.flags.o) ?? path.join(rel.dir, "reports"));
      fs.mkdirSync(dir, { recursive: true });
      safeWrite(dir, path.join(dir, `${id}.md`), renderReport(r));
      safeWrite(dir, path.join(dir, `${id}.json`), toJson(r));
      console.log(`wrote ${path.relative(root, path.join(dir, `${id}.md`))} (+ .json): ${r.ready ? "ready" : `${r.blockers.length} blockers`}; ` +
        `${r.totals.skip} envs skipped, ${r.totals.run} to run, ${r.totals.attest} to attest`);
      return r.ready ? 0 : 1;
    }
    case "agent": {
      const b = buildWorkspace(root);
      const sub = args._[1] ?? "list";
      if (sub === "list") {
        const feed = agentsFeed(b);
        if (args.flags.json) { console.log(JSON.stringify(feed, null, 2)); return 0; }
        const rows = [["AGENT", "ROLE", "STATE", "ITEM", "RELEASE", "UPDATED", "DOING"]];
        for (const a of feed.agents) rows.push([a.id, a.role ?? "-", a.stale ? `${a.state} (stale)` : a.state, a.item ?? "-", a.release ?? "-", a.updated, a.doing ?? ""]);
        console.log(table(rows));
        for (const r of feed.releases) console.log(`release ${r.id} (${r.status}): ${r.done}/${r.items} items done`);
        return 0;
      }
      const id = args._[2];
      if (sub === "beat") {
        if (!id) throw new WriteError("usage: devkit agent beat <id>");
        console.log(`${beatAgent(b, id).id} beat`);
        return 0;
      }
      if (sub === "log") {
        const e = logAgent(b, { id: id ?? "", text: args._.slice(3).join(" "), kind: str(args.flags.kind) as ActivityKind | undefined });
        console.log(`${id} ${e.kind}: ${e.text}`);
        return 0;
      }
      if (!["start", "status", "done"].includes(sub) || !id) throw new WriteError("usage: devkit agent start|status|done <id> [--role r] [--item WI-n] [--release R-x] [--doing \"...\"] [--state s]");
      const state = (sub === "start" ? "running" : sub === "done" ? "done" : str(args.flags.state)) as AgentState | undefined;
      const a = postAgent(b, { id, role: str(args.flags.role), item: str(args.flags.item), release: str(args.flags.release), doing: str(args.flags.doing), state });
      console.log(`${a.id} ${a.state}${a.item ? ` on ${a.item}` : ""}${a.release ? ` (${a.release})` : ""}${a.doing ? `: ${a.doing}` : ""}`);
      return 0;
    }
    case "chat": {
      const b = buildWorkspace(root);
      const agent = args._[1];
      if (!agent || agent === "list") {
        const rows = [["AGENT", "MESSAGES", "UNREAD (owner)", "UNREAD (agent)", "LAST"]];
        for (const c of listChats(b)) rows.push([c.agent, String(c.messages), String(c.unread.human), String(c.unread.agent), c.last ? `${c.last.from}: ${c.last.text.slice(0, 60)}` : ""]);
        console.log(table(rows));
        return 0;
      }
      if (args._[2] === "post") {
        const text = args._.slice(3).join(" ");
        const as = (str(args.flags.as) ?? "agent") as ChatFrom;
        const m = postChat(b, agent, { from: as, text, item: str(args.flags.item) });
        console.log(`#${m.id} ${m.from} -> ${agent}: ${m.text}`);
        return 0;
      }
      if (args._[2]) throw new WriteError("usage: devkit chat [<agent> [post \"<text>\"]]");
      const t = readChat(b, agent);
      if (args.flags.json) { console.log(JSON.stringify(t, null, 2)); return 0; }
      for (const m of t.messages) console.log(`#${m.id} ${m.at} ${m.from}${m.item ? ` [${m.item}]` : ""}: ${m.text}`);
      console.log(`unread: owner ${t.unread.human}, agent ${t.unread.agent}`);
      return 0;
    }
    case "records": {
      const b = buildWorkspace(root);
      const sub = args._[1], repo = args._[2];
      const rel = (d: string) => path.relative(root, d) || ".";
      if (sub === "init") {
        const r = initRecords(b, repo);
        console.log(`${r.created ? "created" : "already set up:"} ${rel(r.dir)} on ${r.branch}${r.ignoreAdded ? " (added /.devkit/ to .gitignore)" : ""}`);
        for (const k of r.kept) console.log(`kept (already in the records dir): ${k}`);
        return 0;
      }
      if (sub === "commit") {
        const r = commitRecords(b, { repo, message: str(args.flags.message) });
        console.log(r.committed ? `committed ${r.files} file(s) to ${RECORDS_BRANCH} (${r.commit}); push: git push origin ${RECORDS_BRANCH}` : "nothing to commit");
        return 0;
      }
      if (sub === "migrate") {
        const r = migrateRecords(b, { dryRun: !!args.flags["dry-run"] });
        for (const f of r.moved) console.log(`${r.dryRun ? "would move" : "moved"} ${f}`);
        for (const f of r.kept) console.log(`kept (already in the records dir): ${f}`);
        console.log(`${r.moved.length} file(s) ${r.dryRun ? "to move" : "moved"} to ${rel(r.dir)}, ${r.kept.length} kept`);
        return 0;
      }
      throw new WriteError("usage: devkit records init|commit|migrate [<repo>] [-m \"<message>\"] [--dry-run]");
    }
    case "autopilot": {
      if (args._[1] !== "state" || args._[2]) throw new WriteError("usage: devkit autopilot state [--json]");
      const { state } = writeAutopilotState(buildWorkspace(root));
      console.log(args.flags.json ? JSON.stringify(state, null, 2) : state.summary);
      return 0;
    }
    case "checks": {
      const b = buildWorkspace(root);
      const sub = args._[1];
      if (sub === "pending" && !args._[2]) {
        const list = listChecks(b, "pending");
        if (args.flags.json) { console.log(JSON.stringify(list, null, 2)); return 0; }
        for (const r of list) console.log(`${r.id} ${r.at}${r.module ? ` from ${r.module}${r.facet ? ` · ${r.facet}` : ""}` : ""}`);
        if (!list.length) console.log("no checks requested");
        return 0;
      }
      if (sub === "done" && args._[2] && !args._[3]) {
        const r = finishChecks(b, { id: args._[2], result: str(args.flags.result) ?? "", summary: str(args.flags.summary), by: str(args.flags.by) });
        console.log(`${r.id} done: ${r.done!.result}${r.done!.summary ? ` · ${r.done!.summary}` : ""}`);
        return 0;
      }
      throw new WriteError("usage: devkit checks pending [--json] | devkit checks done <id> --result pass|fail [--summary \"...\"]");
    }
    case "secrets": {
      // SPEC §4.13: the key never reaches stdout, stderr or an argument list; only the child's environment
      const sub = args._[1];
      if (sub === "env" && !args._[2]) return anthropicKey(root) ? 0 : 1;
      if (sub === "exec" && args._[2]) {
        const key = anthropicKey(root);
        if (!key) { process.stderr.write("devkit: no Anthropic API key is set (enter it on the hub: Dev kit, Settings)\n"); return 1; }
        const r = spawnSync(args._[2], args._.slice(3), { stdio: "inherit", env: { ...process.env, ANTHROPIC_API_KEY: key } });
        if (r.error) { process.stderr.write(`devkit: cannot run ${args._[2]}: ${(r.error as NodeJS.ErrnoException).code ?? "error"}\n`); return 127; }
        return r.status ?? 1;
      }
      throw new WriteError("usage: devkit secrets env | devkit secrets exec -- <command> [args...]");
    }
    case "export": {
      const out = str(args.flags.o) ?? str(args.flags.out);
      if (!out) throw new WriteError("usage: devkit export -o <file> [--now <iso time>]");
      const nowFlag = str(args.flags.now);
      const now = nowFlag ? new Date(nowFlag) : undefined;
      if (now && Number.isNaN(now.getTime())) throw new WriteError(`--now '${nowFlag}' is not a date`);
      const { model } = buildWorkspace(root, now ? { now } : {});
      writeAtomic(out, JSON.stringify(model, null, 2) + "\n");
      console.log(`wrote ${out} (${Object.keys(model.modules).length} modules, ${model.diagnostics.length} diagnostics)`);
      return 0;
    }
    case "serve": {
      const { serve } = await import("../server/index.ts");
      const port = Number(str(args.flags.port) ?? 4477);
      const viewer = str(args.flags.viewer);
      const allowOrigins = (str(args.flags["allow-origin"]) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const allowHosts = (str(args.flags["allow-host"]) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const server = await serve({ root, port, host: str(args.flags.host), viewerDir: viewer ? path.resolve(viewer) : undefined, allowOrigins, allowHosts,
        editorUrl: str(args.flags["editor-url"]), editorTokenFile: str(args.flags["editor-token-file"]) });
      return new Promise<number>((resolve) => server.on("close", () => resolve(0))); // runs until killed
    }
    case "mcp": {
      const { runMcpStdio } = await import("../mcp/index.ts");
      await runMcpStdio(root);
      return new Promise<number>((resolve) => process.stdin.on("close", () => resolve(0)));
    }
    default:
      process.stderr.write(`unknown command '${cmd}'\n\n${HELP}`);
      return 2;
  }
}

export async function cli(argv = process.argv.slice(2)): Promise<void> {
  try {
    const code = await main(argv);
    process.exitCode = code;
  } catch (e) {
    if (e instanceof WriteError) { process.stderr.write(`devkit: ${e.message}\n`); process.exitCode = 2; }
    else throw e;
  }
}

const siteLine = (r: { dir: string; repo: string | null; modules: number }) =>
  `wrote ${r.dir}/index.html (${r.repo ?? "workspace"}, ${r.modules} modules)`;
