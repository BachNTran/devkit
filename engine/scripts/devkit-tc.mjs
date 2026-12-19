#!/usr/bin/env node
// Verify-env runner for the engine's own modules: runs vitest on the given dir(s) and prints
// `DEVKIT-TC <ID> PASS|FAIL` for every test whose name starts with a TC id (e.g. "ENG-TC-001 ...").
// Several tests may share an id: any failure fails the case. Exit code = vitest's exit code.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const filters = process.argv.slice(2).map((p) => path.relative(engine, path.resolve(p)) || ".");
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "devkit-tc-")), "vitest.json");
const vitest = path.join(engine, "node_modules", "vitest", "vitest.mjs");
const r = spawnSync(process.execPath, [vitest, "run", "--reporter=json", `--outputFile=${out}`, ...filters],
  { cwd: engine, stdio: ["ignore", "inherit", "inherit"] });
let report;
try { report = JSON.parse(fs.readFileSync(out, "utf8")); } catch {
  console.error("devkit-tc: vitest produced no JSON report");
  process.exit(r.status || 1);
}
const cases = new Map();
for (const file of report.testResults ?? []) {
  for (const t of file.assertionResults ?? []) {
    const m = /\b([A-Z][A-Z0-9]*-TC-\d+)\b/.exec(t.fullName ?? t.title ?? "");
    if (!m || t.status === "skipped" || t.status === "pending") continue;
    cases.set(m[1], cases.get(m[1]) === "FAIL" || t.status !== "passed" ? "FAIL" : "PASS");
  }
}
for (const [id, res] of [...cases].sort()) console.log(`DEVKIT-TC ${id} ${res}`);
process.exit(r.status ?? 1);
