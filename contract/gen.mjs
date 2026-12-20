#!/usr/bin/env node
// One contract, generated (WI-0038, design review finding 9). Reads foundation/schemas/*.schema.json
// and writes files.generated.ts: a TypeScript type per file format and the fixed sets (kinds, style
// values, mark types) as const arrays. No dependency: the schemas use a small subset of JSON Schema.
//   node contract/gen.mjs          write the file
//   node contract/gen.mjs --check  exit 1 if the file is out of date
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMAS = path.resolve(here, "../foundation/schemas");
const OUT = path.join(here, "files.generated.ts");

/** Type names: schema file -> { JSON pointer under the root: name }. Unnamed objects are inlined. */
const NAMES = {
  "workspace": { "": "WorkspaceFile" },
  "module": { "": "ModuleManifest" },
  "requirements": { "": "RequirementsFile" },
  "testplan": { "": "TestplanFile" },
  "facet": { "": "FacetFile", "/properties/nodes/items": "FacetNode", "/properties/nodes/items/properties/style": "NodeStyle", "/properties/edges/items": "FacetEdge" },
  "layout": { "": "LayoutFile" },
  "lock": { "": "LockFile" },
  "traveler": { "": "TravelerFile" },
  "workitem": { "": "WorkItemFile", "/properties/thread/items": "ThreadEntry", "/properties/place": "Place", "/properties/thread/items/properties/place": "Place", "/properties/from/items": "ItemSource" },
  "release": { "": "ReleaseFile" },
  "feedback": { "": "FeedbackFile", "/properties/items/items": "FeedbackItem" },
  "draft": { "": "FacetDraft", "/properties/nodes/items": "DraftNodeOp", "/properties/edges/items": "DraftEdgeOp", "/properties/marks/items": "SketchMark" },
  "version": { "": "VersionManifestFile" },
  "inbox": { "": "InboxEntry", "/properties/targets/items": "InboxTarget" },
  "docstree": { "": "DocsTreeFile", "/$defs/node": "DocsTreeNode" },
  "settings": { "": "SettingsFile" },
};
/** Fixed sets: name -> [schema file, JSON pointer to the schema holding the `enum`]. */
const SETS = {
  NODE_KINDS: ["facet", "/$defs/standardNodeKind"],
  EDGE_KINDS: ["facet", "/$defs/standardEdgeKind"],
  VIEWPOINTS: ["facet", "/$defs/standardViewpoint"],
  MODULE_KINDS: ["module", "/$defs/standardModuleKind"],
  NODE_SHAPES: ["facet", "/properties/nodes/items/properties/style/properties/shape"],
  NODE_ACCENTS: ["facet", "/properties/nodes/items/properties/style/properties/accent"],
  NODE_ICONS: ["facet", "/properties/nodes/items/properties/style/properties/icon"],
  MARK_TYPES: ["draft", "/properties/marks/items/properties/type"],
  WORK_STATUSES: ["workitem", "/properties/status"],
  WORK_TYPES: ["workitem", "/properties/type"],
  FEEDBACK_STATUSES: ["feedback", "/properties/items/items/properties/status"],
};

const at = (schema, ptr) => ptr.split("/").slice(1).reduce((o, k) => o?.[k.replace(/~1/g, "/").replace(/~0/g, "~")], schema);
const key = (k) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k));
const lit = (v) => JSON.stringify(v);

function emitType(file, s, ptr, ind, named) {
  const name = NAMES[file]?.[ptr];
  if (name && !named) return name;
  if (!s || typeof s !== "object") return "unknown";
  if (s.$ref) return s.$ref.startsWith("#/$defs/") ? emitType(file, at(schemas[file], s.$ref.slice(1)), s.$ref.slice(1), ind) : "unknown";
  if ("const" in s) return lit(s.const);
  if (s.enum) return s.enum.map(lit).join(" | ");
  if (s.oneOf || s.anyOf) return (s.oneOf ?? s.anyOf).map((x, i) => emitType(file, x, `${ptr}/${s.oneOf ? "oneOf" : "anyOf"}/${i}`, ind)).join(" | ");
  const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : s.properties ? ["object"] : [];
  if (types.length > 1) return types.map((t) => emitType(file, { ...s, type: t }, ptr, ind)).join(" | ");
  switch (types[0]) {
    case "string": return "string";
    case "integer": case "number": return "number";
    case "boolean": return "boolean";
    case "null": return "null";
    case "array": {
      const it = emitType(file, s.items, `${ptr}/items`, ind);
      if (s.minItems && s.minItems === s.maxItems && s.minItems <= 4) return `[${Array(s.minItems).fill(it).join(", ")}]`;
      return /[|&]/.test(it) ? `(${it})[]` : `${it}[]`;
    }
    case "object": {
      const req = new Set(s.required ?? []);
      const pad = "  ".repeat(ind + 1);
      const lines = [];
      for (const [k, v] of Object.entries(s.properties ?? {})) {
        if (v?.description) lines.push(`${pad}/** ${v.description.replace(/\*\//g, "* /")} */`);
        lines.push(`${pad}${key(k)}${req.has(k) ? "" : "?"}: ${emitType(file, v, `${ptr}/properties/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`, ind + 1)};`);
      }
      if (s.additionalProperties && typeof s.additionalProperties === "object")
        lines.push(`${pad}[k: string]: ${emitType(file, s.additionalProperties, `${ptr}/additionalProperties`, ind + 1)};`);
      else if (s.additionalProperties !== false) lines.push(`${pad}[k: string]: unknown;`);
      else if (s.patternProperties?.["^x-"]) lines.push(`${pad}[k: \`x-\${string}\`]: unknown;`);
      return lines.length ? `{\n${lines.join("\n")}\n${"  ".repeat(ind)}}` : "Record<string, never>";
    }
    default: return "unknown";
  }
}

const schemas = Object.fromEntries(fs.readdirSync(SCHEMAS).filter((f) => f.endsWith(".schema.json")).sort()
  .map((f) => [f.replace(".schema.json", ""), JSON.parse(fs.readFileSync(path.join(SCHEMAS, f), "utf8"))]));

let out = `// GENERATED by contract/gen.mjs from foundation/schemas/*.schema.json. Do not edit (WAY-8):
// change the schema, then run \`node contract/gen.mjs\`. A test fails when this file is stale.
/* eslint-disable */\n`;
for (const [set, [file, ptr]] of Object.entries(SETS)) {
  const values = at(schemas[file], ptr)?.enum;
  if (!values) throw new Error(`set ${set}: no enum at ${file}${ptr}`);
  out += `\nexport const ${set} = ${JSON.stringify(values)} as const;\n`;
}
const emitted = new Set();
for (const file of Object.keys(schemas)) {
  const names = NAMES[file];
  if (!names) throw new Error(`schema ${file} has no type name in NAMES`);
  for (const [ptr, name] of Object.entries(names)) {
    if (emitted.has(name)) continue; // one schema used in two places (e.g. a place on an item and on an entry)
    emitted.add(name);
    const s = ptr ? at(schemas[file], ptr) : schemas[file];
    if (!s) throw new Error(`${file}${ptr}: not found`);
    const desc = s.description ?? (ptr ? undefined : schemas[file].title);
    out += `\n${desc ? `/** ${desc.replace(/\*\//g, "* /")} */\n` : ""}export type ${name} = ${emitType(file, s, ptr, 0, true)};\n`;
  }
}

if (process.argv.includes("--check")) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (cur !== out) { console.error("contract/files.generated.ts is stale: run node contract/gen.mjs"); process.exit(1); }
  console.log("contract: up to date");
} else {
  fs.writeFileSync(OUT, out);
  console.log(`wrote ${path.relative(process.cwd(), OUT)}`);
}
export { out as generated };
