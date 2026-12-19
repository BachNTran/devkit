// DIA-12: sketch marks on any view. A derived facet has no file, so its draft (marks only) sits in the
// module's facets/ dir as <facet>.draft.yaml; authored facets' drafts are read by the loader (SPEC §3.2).
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { Diagnostics } from "./diag.ts";
import type { LoadedModule } from "./loader.ts";
import { draftFile } from "./loader.ts";
import { SchemaValidator } from "./schema.ts";
import type { FacetDraft, FacetView } from "./types.ts";

export class SketchReader {
  private validator: SchemaValidator;
  constructor(root: string, foundation?: string) { this.validator = SchemaValidator.forWorkspace(root, foundation); }
  check(data: unknown): string[] { return this.validator.check("draft", data); }
}

/** Attach a derived facet's sketch draft, if any; block/link ops on a derived facet are refused with a warning. */
export function withSketch(f: FacetView, m: LoadedModule, r: SketchReader, diags: Diagnostics): FacetView {
  const file = draftFile(path.join(m.dir, "facets"), f.id);
  if (!fs.existsSync(file)) return f;
  let d: FacetDraft;
  try { d = YAML.parse(fs.readFileSync(file, "utf8")) as FacetDraft; } catch (e) {
    diags.error("schema", `${path.relative(path.dirname(m.dir), file)}: ${(e as Error).message}`, m.id);
    return f;
  }
  const problems = r.check(d);
  if (problems.length) { diags.error("schema", `${f.id}.draft.yaml: ${problems.join("; ")}`, m.id); return f; }
  if (d.nodes?.length || d.edges?.length) diags.warn("derived-draft-ops", `${f.id}.draft.yaml: facet '${f.id}' is derived; only its sketch marks are shown`, m.id);
  return d.marks?.length ? { ...f, draft: { devkit: 1, facet: f.id, updated: d.updated, by: d.by, nodes: [], edges: [], marks: d.marks } } : f;
}
