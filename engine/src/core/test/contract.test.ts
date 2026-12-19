// WI-0038: one contract. Fails when SPEC, the schemas, the generated contract, the engine and the
// viewer drift apart. The contract lives in contract (files.generated.ts from the schemas,
// model.ts for SPEC §5); the engine and the viewer import it instead of keeping copies.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ENGINE_DIR } from "../../../test/helpers.ts";
import {
  EDGE_KINDS, MARK_TYPES, MODULE_KINDS, NODE_ACCENTS, NODE_ICONS, NODE_KINDS, NODE_SHAPES, VIEWPOINTS,
} from "../../../../contract/files.generated.ts";

const DEVKIT = path.resolve(ENGINE_DIR, "..");
const read = (rel: string) => fs.readFileSync(path.join(DEVKIT, rel), "utf8");
const spec = read("SPEC.md");

/** Top-level member names of each `interface X { ... }` in a TypeScript text (comments stripped). */
function interfaces(ts: string): Map<string, string[]> {
  const src = ts.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const out = new Map<string, string[]>();
  for (const m of src.matchAll(/interface\s+(\w+)[^{]*\{/g)) {
    let depth = 1, i = m.index! + m[0].length, cur = "";
    const members: string[] = [];
    for (; i < src.length && depth > 0; i++) {
      const c = src[i];
      if ("{([<".includes(c)) depth++;
      else if ("})]>".includes(c)) depth--;
      if (depth === 1 && (c === ";" || c === "\n")) { members.push(cur); cur = ""; } else if (depth >= 1) cur += c;
    }
    members.push(cur);
    out.set(m[1], members.map((s) => /^\s*(\w+)\??\s*:/.exec(s)?.[1]).filter((x): x is string => !!x).sort());
  }
  return out;
}
/** The backticked words of the SPEC line that starts with `label`, up to the next blank line. */
function specWords(label: string): string[] {
  const i = spec.indexOf(`\n${label}`);
  expect(i, `SPEC has "${label}"`).toBeGreaterThan(0);
  const end = Math.min(...["\n\n", "`.\n", "`. "].map((e) => spec.indexOf(e, i + 1)).filter((x) => x > 0));
  const para = spec.slice(i + 1, end + 1);
  return [...para.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1].split(/\s+/));
}
const tableRow = (key: string) => (new RegExp("\\| `" + key + "` \\| `([^`]+)` \\|").exec(spec)?.[1] ?? "").split(" ");

describe("one contract (WI-0038)", () => {
  it("ENG-TC-030 the generated contract is up to date with the schemas", () => {
    const out = execFileSync(process.execPath, [path.join(DEVKIT, "contract/gen.mjs"), "--check"], { encoding: "utf8" });
    expect(out).toContain("up to date");
  });

  it("ENG-TC-030 SPEC states the same fixed sets as the schemas", () => {
    expect(specWords("Node kinds:").sort()).toEqual([...NODE_KINDS].sort());
    expect(specWords("Edge kinds:").sort()).toEqual([...EDGE_KINDS].sort());
    expect(specWords("Viewpoints (standard):").sort()).toEqual([...VIEWPOINTS].sort());
    expect(tableRow("shape")).toEqual([...NODE_SHAPES]);
    expect(tableRow("accent")).toEqual([...NODE_ACCENTS]);
    expect(tableRow("icon")).toEqual([...NODE_ICONS]);
    // module kinds: SPEC lists them in prose; `workspace` is the engine's own root kind
    const mk = /standard module kind \(MOD-13\): ([^;]+);/.exec(spec.replace(/\n\s*/g, " "))?.[1].split(/,\s*/) ?? [];
    expect(["workspace", ...mk].sort()).toEqual([...MODULE_KINDS].sort());
    const marks = spec.slice(spec.indexOf("**Sketch marks (DIA-12)**"), spec.indexOf("### 3.1"));
    for (const t of MARK_TYPES) expect(marks, `SPEC §3.2 names mark type ${t}`).toMatch(new RegExp(`\\b${t}\\b`));
  });

  it("ENG-TC-030 SPEC §5 and the contract's model have the same fields", () => {
    const s5 = spec.slice(spec.indexOf("## 5. Engine output"));
    const block = s5.slice(s5.indexOf("```ts"), s5.indexOf("```", s5.indexOf("```ts") + 5));
    const fromSpec = interfaces(block);
    const fromContract = interfaces(read("contract/model.ts"));
    for (const name of ["Model", "RepoView", "DevkitView", "ModuleView", "FacetView", "NodeView", "EdgeView"]) {
      expect(fromSpec.get(name), `SPEC §5 has interface ${name}`).toBeDefined();
      expect(fromContract.get(name), `contract field list of ${name} matches SPEC §5`).toEqual(fromSpec.get(name));
    }
  });

  it("ENG-TC-030 the engine and the viewer import the contract instead of keeping copies", () => {
    const engineTypes = read("engine/src/core/types.ts");
    const viewerTypes = read("viewer/src/types.ts");
    for (const t of ["Model", "ModuleView", "FacetView", "NodeView", "FacetDraft", "FeedbackItem", "WorkItem"]) {
      expect(engineTypes, `engine declares no own ${t}`).not.toMatch(new RegExp(`(interface|type) ${t}\\b(?! = VersionManifestFile)`));
    }
    expect(engineTypes).toContain("contract/model.ts");
    // the on-disk formats are the generated ones, aliased, never declared again (WI-0038 follow-up)
    for (const t of ["WorkspaceFile", "ModuleManifest", "TravelerFile", "LockFile", "FacetFile", "FacetNode", "FacetEdge", "LayoutFile"]) {
      expect(engineTypes, `engine aliases the generated ${t}`).toContain(`export type ${t} = F.${t};`);
      expect(engineTypes, `engine declares no own ${t}`).not.toMatch(new RegExp(`interface ${t}\\b`));
    }
    expect(engineTypes).toMatch(/export type (Requirement|TestCase|TravelerRecord|Approval) = /);
    expect(viewerTypes).toContain("contract/index.ts");
    expect(viewerTypes).not.toMatch(/interface (Model|ModuleView|FacetView|NodeView|WorkItem)\b/);
    expect(read("viewer/src/lib/shapes.ts")).not.toMatch(/'parallelogram'\s*,\s*'cylinder'/);
    expect(read("viewer/src/lib/measure.ts")).toContain("new Set(NODE_KINDS)");
    expect(read("engine/src/core/model.ts")).not.toMatch(/"start end step/);
  });
});
