#!/usr/bin/env node
// The viewer's browser checks run against a real engine export (WI-0038 follow-up), not a hand-built
// model: this writes `devkit export` of the engine's mini test workspace to test/fixtures/mini.model.json,
// with a fixed clock and no data dir, so the file is the same on every machine.
//   node engine/scripts/viewer-fixture.mjs           write it
//   node engine/scripts/viewer-fixture.mjs --check   exit 1 if it is out of date
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(engine, "test", "fixtures", "mini");
const target = path.join(engine, "test", "fixtures", "mini.model.json");
export const NOW = "2026-12-18T00:00:00.000Z";

const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "devkit-fixture-")), "model.json");
const data = fs.mkdtempSync(path.join(os.tmpdir(), "devkit-fixture-data-")); // empty: no review marks from anywhere
const r = spawnSync(process.execPath, [path.join(engine, "bin", "devkit.mjs"), "export", "-o", tmp, "--now", NOW, "--root", root],
  { encoding: "utf8", env: { ...process.env, DEVKIT_DATA: data } });
if (r.status !== 0) { process.stderr.write(r.stdout + r.stderr); process.exit(r.status ?? 1); }
const fresh = fs.readFileSync(tmp, "utf8");
if (process.argv.includes("--check")) {
  const now = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
  if (now !== fresh) { console.log(`${path.relative(process.cwd(), target)} is out of date (run: node engine/scripts/viewer-fixture.mjs)`); process.exit(1); }
  console.log("viewer fixture: up to date");
} else {
  fs.writeFileSync(target, fresh);
  console.log(`wrote ${path.relative(process.cwd(), target)} (${JSON.parse(fresh).modules ? Object.keys(JSON.parse(fresh).modules).length : 0} modules)`);
}
