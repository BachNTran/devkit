#!/usr/bin/env node
// Verify-env runner (TST-1): runs this module's vitest suite and prints `DEVKIT-TC <ID> PASS|FAIL` for every
// test whose name starts with a TC id. Several tests may share an id: any failure fails the case.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "devkit-vscode-tc-")), "vitest.json");
const r = spawnSync(process.execPath, [path.join(dir, "node_modules/vitest/vitest.mjs"), "run", "--reporter=json", `--outputFile=${out}`],
  { cwd: dir, stdio: ["ignore", "inherit", "inherit"] });
let report;
try { report = JSON.parse(fs.readFileSync(out, "utf8")); } catch { console.error("tc: vitest produced no JSON report"); process.exit(r.status || 1); }
const cases = new Map();
for (const file of report.testResults ?? []) for (const t of file.assertionResults ?? []) {
  const m = /\b([A-Z][A-Z0-9]*-TC-\d+)\b/.exec(t.fullName ?? t.title ?? "");
  if (m && t.status !== "skipped" && t.status !== "pending") cases.set(m[1], cases.get(m[1]) === "FAIL" || t.status !== "passed" ? "FAIL" : "PASS");
}
for (const [id, res] of [...cases].sort()) console.log(`DEVKIT-TC ${id} ${res}`);
process.exit(r.status ?? 1);
