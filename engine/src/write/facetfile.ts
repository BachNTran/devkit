// Upsert an authored facet (and optionally its layout). Validated before anything is written.
import { moduleFiles, schemasOf } from "../core/access.ts";
import path from "node:path";
import YAML from "yaml";
import type { Built } from "../core/model.ts";
import type { FacetEdge, FacetFile, FacetNode } from "../core/types.ts";
import { json, safeWrite, WriteError, withWriteLock } from "./files.ts";

const NODE_KEYS = ["id", "kind", "label", "doc", "detail", "module", "facet", "source", "group", "tags", "style"] as const;
const EDGE_KEYS = ["id", "from", "to", "kind", "label"] as const;

/** Accepts a FacetFile or a FacetView (engine-added fields are stripped). Returns the written file paths. */
function upsertFacetUnlocked(built: Built, moduleId: string, facetId: string, body: unknown): { file: string; layoutFile?: string } {
  const m = moduleFiles(built, moduleId);
  if (!m) throw new WriteError(`unknown module '${moduleId}'`);
  if (!/^[A-Za-z0-9._-]+$/.test(facetId)) throw new WriteError(`bad facet id '${facetId}'`);
  if (!body || typeof body !== "object") throw new WriteError("facet body must be an object");
  const b = body as Record<string, unknown> & { nodes?: Record<string, unknown>[]; edges?: Record<string, unknown>[] };
  if (b.id !== undefined && b.id !== facetId) throw new WriteError(`body id '${String(b.id)}' does not match '${facetId}'`);

  const facet: FacetFile = {
    devkit: 1, id: facetId, viewpoint: String(b.viewpoint ?? ""), title: String(b.title ?? ""),
    ...(b.summary ? { summary: String(b.summary) } : {}),
    ...(b.direction ? { direction: b.direction as "RIGHT" | "DOWN" } : {}),
    nodes: (Array.isArray(b.nodes) ? b.nodes : []).map((n) => authoredNode(pickKeys(n, NODE_KEYS), m.path)),
    edges: (Array.isArray(b.edges) ? b.edges : []).map((e) => {
      const out = pickKeys(e, EDGE_KEYS) as unknown as FacetEdge;
      if (out.id && /^e\d+$/.test(out.id)) delete out.id; // engine-assigned ids are not authored
      return out;
    }),
  };
  const problems = schemasOf(built).check("facet", facet);
  const ids = new Set<string>();
  for (const n of facet.nodes) { if (ids.has(n.id)) problems.push(`duplicate node id '${n.id}'`); ids.add(n.id); }
  const groups = new Set(facet.nodes.filter((n) => n.kind === "group").map((n) => n.id));
  for (const n of facet.nodes) if (n.group && !groups.has(n.group)) problems.push(`node '${n.id}': unknown group '${n.group}'`);
  for (const e of facet.edges ?? []) if (!ids.has(e.from) || !ids.has(e.to)) problems.push(`edge ${e.from} -> ${e.to}: missing node`);
  if (problems.length) throw new WriteError(`invalid facet: ${problems.join("; ")}`);

  const existing = m.facets.find((f) => f.data.id === facetId);
  const file = existing?.file ?? path.join(m.dir, "facets", `${facetId}.facet.yaml`);
  safeWrite(m.dir, file, YAML.stringify(facet, { lineWidth: 0 }));
  let layoutFile: string | undefined;
  const layout = b.layout as Record<string, { x: number; y: number }> | undefined;
  if (layout && typeof layout === "object") {
    layoutFile = path.join(path.dirname(file), `${facetId}.layout.json`);
    const nodes = Object.fromEntries(Object.entries(layout).filter(([k, p]) => ids.has(k) && p && typeof p.x === "number" && typeof p.y === "number")
      .sort(([a], [c]) => (a < c ? -1 : 1)).map(([k, p]) => [k, { x: Math.round(p.x), y: Math.round(p.y) }]));
    safeWrite(m.dir, layoutFile, json({ nodes }));
  }
  return { file, layoutFile };
}

function pickKeys(o: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (o?.[k] !== undefined && o[k] !== null) out[k] = o[k];
  return out;
}

/** A NodeView's resolved `doc` object back to the authored `doc:` ref; a doc outside the module (a module
 *  node showing its target's README) is not authored and is dropped. */
function authoredNode(n: Record<string, unknown>, modulePath: string): FacetNode {
  const d = n.doc as { path?: unknown; anchor?: unknown } | string | undefined;
  if (d && typeof d === "object") {
    const rel = typeof d.path === "string" ? path.posix.relative(modulePath || ".", d.path) : "";
    if (!rel || rel.startsWith("..")) delete n.doc;
    else n.doc = typeof d.anchor === "string" && d.anchor ? `${rel}#${d.anchor}` : rel;
  }
  return n as unknown as FacetNode;
}

/** upsertFacet under the workspace write lock (D-109, WI-0036). */
export function upsertFacet(built: Built, moduleId: string, facetId: string, body: unknown): { file: string; layoutFile?: string } {
  return withWriteLock(built.root, () => upsertFacetUnlocked(built, moduleId, facetId, body));
}
