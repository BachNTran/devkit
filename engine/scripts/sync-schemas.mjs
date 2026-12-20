#!/usr/bin/env node
// Copy foundation/schemas/*.schema.json and foundation/settings.yaml (the source of truth) into engine/schemas/
// (bundled fallback: schemas, and the rule setting defaults, SPEC §2.7).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.resolve(engine, "..", "foundation", "schemas");
const dst = path.join(engine, "schemas");
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src).filter((f) => f.endsWith(".schema.json"))) fs.copyFileSync(path.join(src, f), path.join(dst, f));
fs.copyFileSync(path.resolve(src, "..", "settings.yaml"), path.join(dst, "settings.yaml"));
console.log(`synced schemas ${src} -> ${dst}`);
