#!/usr/bin/env node
// Import boundaries (WI-0040, design review finding 15): the layering, checked on every source file.
//   core   imports only core            (it reads; it never writes, serves or prints)
//   write  imports core and write
//   server imports core, write, server
//   mcp    imports core, write, mcp
//   cli    may import every layer       (it starts the server and the MCP server)
//   viewer imports nothing from the engine's source (it reads model.json and the HTTP API only)
//   vscode imports nothing from the engine's or the viewer's source (the HTTP API only; type-only contract imports are fine)
// Tests (*/test/*) are not checked. Exit 1 and list every crossing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const devkit = process.env.DEVKIT_CHECK_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."); // override: tests
const engineSrc = path.join(devkit, "engine", "src");
const viewerSrc = path.join(devkit, "viewer", "src");
const vscodeSrc = path.join(devkit, "vscode", "src");
const ALLOWED = {
  core: ["core"], write: ["core", "write"], server: ["core", "write", "server"], mcp: ["core", "write", "mcp"],
  cli: ["core", "write", "server", "mcp", "cli"],
};
const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^"'`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function files(dir, re) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "test" && e.name !== "node_modules") out.push(...files(p, re)); }
    else if (re.test(e.name)) out.push(p);
  }
  return out;
}
const layerOf = (file) => path.relative(engineSrc, file).split(path.sep)[0];
const problems = [];
for (const f of files(engineSrc, /\.ts$/)) {
  const from = layerOf(f);
  const text = fs.readFileSync(f, "utf8");
  for (const m of text.matchAll(IMPORT)) {
    const spec = m[1] ?? m[2];
    if (!spec.startsWith(".")) continue;
    const target = path.resolve(path.dirname(f), spec);
    if (!target.startsWith(engineSrc + path.sep)) continue;
    const to = layerOf(target);
    if (!(ALLOWED[from] ?? []).includes(to)) problems.push(`${path.relative(devkit, f)}: ${from} may not import ${to} (${spec})`);
  }
}
for (const f of files(viewerSrc, /\.(ts|tsx)$/)) {
  for (const m of fs.readFileSync(f, "utf8").matchAll(IMPORT)) {
    const spec = m[1] ?? m[2];
    const target = spec.startsWith(".") ? path.resolve(path.dirname(f), spec) : "";
    if (target.startsWith(path.join(devkit, "engine") + path.sep)) problems.push(`${path.relative(devkit, f)}: the viewer may not import engine source (${spec})`);
  }
}
for (const f of files(vscodeSrc, /\.ts$/)) {
  for (const m of fs.readFileSync(f, "utf8").matchAll(IMPORT)) {
    const spec = m[1] ?? m[2];
    const target = spec.startsWith(".") ? path.resolve(path.dirname(f), spec) : "";
    for (const other of ["engine", "viewer"]) if (target.startsWith(path.join(devkit, other) + path.sep)) problems.push(`${path.relative(devkit, f)}: the VS Code extension may not import ${other} source (${spec})`);
    if (spec.startsWith("node:")) problems.push(`${path.relative(devkit, f)}: the VS Code extension must stay web-compatible, no Node module (${spec})`);
  }
}
for (const p of problems) console.log(p);
console.log(problems.length ? `\n${problems.length} import boundary crossing(s)` : "import boundaries: ok");
process.exit(problems.length ? 1 : 0);
