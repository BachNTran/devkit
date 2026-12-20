// buildModel(root): files -> Model (SPEC §5). Pure: reads files, never writes.
import path from "node:path";
import { cmp, Diagnostics } from "./diag.ts";
import { deriveFacet, derivedIds, type Ctx, type ModInfo } from "./derive.ts";
import { computeClosures, dependencyIds, expandArtifacts, moduleHash, nodeHash } from "./hash.ts";
import { loadWorkspace, ROOT_ID, type LoadedModule, type LoadedWorkspace } from "./loader.ts";
import { readDoc, readModuleDoc } from "./docs.ts";
import { envStatus, latestRecord, moduleApproved, moduleStatus, nodeReview, sinceApproval, testResult } from "./traveler.ts";
import type { EntryView, FacetView, InterfaceDecl, Model, ModuleView, NodeView, Requirement } from "./types.ts";
import { devkitDir, devkitView, repoViews } from "./versions.ts";
import { envIdentity, recordKey, staleReasons, verifyKey } from "./identity.ts";
import { validateWork } from "./work.ts";
// the fixed sets come from the schemas, through the contract (WI-0038)
import { EDGE_KINDS, MODULE_KINDS, NODE_KINDS, VIEWPOINTS } from "../../../contract/files.generated.ts";
import { withSketch, SketchReader } from "./sketch.ts";
import { buildDocs } from "./doctree.ts";
import { SchemaValidator } from "./schema.ts";
import { checkDocDepth, resolveSettings } from "./settings.ts";

export const STANDARD_NODE_KINDS: ReadonlySet<string> = new Set(NODE_KINDS);
export const STANDARD_EDGE_KINDS: ReadonlySet<string> = new Set(EDGE_KINDS);
export const STANDARD_VIEWPOINTS: ReadonlySet<string> = new Set(VIEWPOINTS);

/** The model plus what the write side needs (module dirs, raw files). */
export interface Built {
  root: string;
  model: Model;
  loaded: LoadedWorkspace;
  modules: Map<string, LoadedModule>;
}

export function buildModel(root: string, opts: { now?: Date } = {}): Model {
  return buildWorkspace(root, opts).model;
}

/**
 * Files -> model in named stages, each returning what the next needs (design review finding 17):
 * index -> interfaces -> hashes -> requirements and tests -> work -> module views -> facets -> model.
 * No stage changes what the loader read.
 */
export function buildWorkspace(rootDir: string, opts: { now?: Date } = {}): Built {
  const diags = new Diagnostics();
  const loaded = loadWorkspace(rootDir, diags);
  const root = loaded.root;
  const index = indexModules(loaded, diags);
  const ifaces = indexInterfaces(index.modules, diags);
  const h = hashStage(index.modules, diags);
  const reqs = requirementsStage(index.modules, diags);
  const work = validateWork(loaded.items, loaded.releases, new Set(index.modules.keys()), diags);
  const mods = viewsStage(loaded, index, ifaces, h, diags);
  const ctx: Ctx = { mods, ifaces, reqs, work, repos: loaded.repos };
  const out = facetsStage(mods, ctx, new SketchReader(root, loaded.file.foundation), diags);
  const model: Model = {
    devkit: 1,
    generatedAt: (opts.now ?? new Date()).toISOString(),
    workspace: {
      name: loaded.file.name, title: loaded.file.title ?? loaded.file.name, ...pick(loaded.file, ["summary"]), root: "workspace",
      repos: repoViews(loaded, diags, h.hashes), devkit: devkitView(loaded, diags),
    },
    modules: out,
    work,
    diagnostics: [],
    feedback: collectFeedback(index.modules, diags),
    docs: buildDocs(loaded, out, SchemaValidator.forWorkspace(root, loaded.file.foundation), diags), // SPEC §5.4, DOC-14
  };
  model.diagnostics = diags.sorted(); // last: every stage above may add to it
  return { root, model, loaded, modules: index.modules };
}

interface Index {
  modules: Map<string, LoadedModule>;     // unique ids, first one wins
  parent: Map<string, string | null>;     // after dropped duplicates
  children: Map<string, string[]>;        // sorted
}

/** 1. Unique module ids; parent and child links (a parent that was a dropped duplicate becomes the root). */
function indexModules(loaded: LoadedWorkspace, diags: Diagnostics): Index {
  const modules = new Map<string, LoadedModule>();
  for (const m of loaded.modules) {
    if (modules.has(m.id)) {
      diags.error("duplicate-module-id", `module id '${m.id}' at ${m.path} is already used by ${modules.get(m.id)!.path || "(root)"}; ignored`, m.id);
      continue;
    }
    modules.set(m.id, m);
  }
  const parent = new Map<string, string | null>();
  const children = new Map<string, string[]>([...modules.keys()].map((id) => [id, []]));
  for (const m of modules.values()) {
    const p = m.parent && !modules.has(m.parent) ? ROOT_ID : m.parent;
    parent.set(m.id, p);
    if (p) children.get(p)!.push(m.id);
  }
  for (const list of children.values()) list.sort(cmp);
  return { modules, parent, children };
}

/** 2. Every provided interface by "<module>#<id>"; unresolved requires/implements are errors. */
function indexInterfaces(modules: Map<string, LoadedModule>, diags: Diagnostics): Map<string, { module: string; decl: InterfaceDecl }> {
  const ifaces = new Map<string, { module: string; decl: InterfaceDecl }>();
  for (const m of modules.values()) {
    for (const p of m.manifest.provides ?? []) {
      const ref = `${m.id}#${p.id}`;
      if (ifaces.has(ref)) diags.error("duplicate-interface-id", `interface '${p.id}' declared twice`, m.id);
      ifaces.set(ref, { module: m.id, decl: p });
    }
  }
  for (const m of modules.values()) {
    for (const r of m.manifest.requires ?? [])
      if (!ifaces.has(r.interface)) diags.error("unresolved-interface", `requires '${r.interface}': no such module/interface`, m.id);
    for (const ref of m.manifest.implements ?? [])
      if (!ifaces.has(ref)) diags.error("unresolved-interface", `implements '${ref}': no such module/interface`, m.id);
  }
  return ifaces;
}

interface Hashes { artifacts: Map<string, ReturnType<typeof expandArtifacts>>; hashes: Map<string, string>; closures: Map<string, string> }

/** 3. Artifacts, module hashes and closures; locks that no longer match. */
function hashStage(modules: Map<string, LoadedModule>, diags: Diagnostics): Hashes {
  const artifacts = new Map<string, ReturnType<typeof expandArtifacts>>();
  const hashes = new Map<string, string>();
  const deps = new Map<string, string[]>();
  for (const m of modules.values()) {
    const files = expandArtifacts(m, diags);
    artifacts.set(m.id, files);
    hashes.set(m.id, moduleHash(files));
    deps.set(m.id, dependencyIds(m).filter((d) => modules.has(d)));
  }
  const closures = computeClosures(hashes, deps, diags);
  for (const m of modules.values()) {
    if (m.isRoot) continue;
    if (!m.lock) diags.info("lock-missing", `no module.lock.json (run: devkit lock ${m.id})`, m.id);
    else if (m.lock.hash !== hashes.get(m.id) || m.lock.closure !== closures.get(m.id))
      diags.warn("lock-out-of-date", `module.lock.json ${m.lock.hash !== hashes.get(m.id) ? "hash" : "closure"} differs from the files (run: devkit lock ${m.id})`, m.id);
  }
  return { artifacts, hashes, closures };
}

/** 4. Requirement and test ids are global; every reference must resolve. */
function requirementsStage(modules: Map<string, LoadedModule>, diags: Diagnostics): Map<string, { module: string; req: Requirement }> {
  const reqs = new Map<string, { module: string; req: Requirement }>();
  const testIds = new Map<string, string>();
  for (const m of modules.values()) {
    for (const q of m.requirements) {
      if (reqs.has(q.id)) diags.error("duplicate-requirement-id", `${q.id} already declared in ${reqs.get(q.id)!.module}`, m.id);
      else reqs.set(q.id, { module: m.id, req: q });
    }
    for (const t of m.tests) {
      if (testIds.has(t.id)) diags.error("duplicate-test-id", `${t.id} already declared in ${testIds.get(t.id)}`, m.id);
      else testIds.set(t.id, m.id);
    }
  }
  const verified = new Set<string>();
  for (const m of modules.values()) {
    const envs = new Set((m.manifest.verify ?? []).map((e) => e.env));
    for (const q of m.requirements)
      if (q.parent && !reqs.has(q.parent)) diags.warn("requirement-unknown-parent", `${q.id}: parent ${q.parent} not found`, m.id);
    for (const t of m.tests) {
      if (!envs.has(t.env)) diags.error("test-unknown-env", `${t.id}: env '${t.env}' is not a verify env of this module`, m.id);
      for (const r of Array.isArray(t.verifies) ? t.verifies : []) {
        if (!reqs.has(r)) diags.error("test-unknown-requirement", `${t.id} verifies unknown requirement ${r}`, m.id);
        verified.add(r);
      }
    }
  }
  for (const [id, { module }] of reqs) if (!verified.has(id)) diags.info("requirement-unverified", `${id} has no test verifying it`, module);
  return reqs;
}

/** 6. One view per module, without facets: verification by key (MOD-8), tests, entries, approval. */
function viewsStage(loaded: LoadedWorkspace, index: Index, ifaces: Map<string, unknown>, h: Hashes, diags: Diagnostics): Map<string, ModInfo> {
  const mods = new Map<string, ModInfo>();
  const kit = devkitDir(loaded);
  const settings = resolveSettings(loaded.root, loaded.settings, index.modules, index.parent, diags); // LAY-13
  for (const m of index.modules.values()) {
    const closure = h.closures.get(m.id)!;
    const t = m.traveler;
    const keys = new Map<string, string>();
    const verify = (m.manifest.verify ?? []).map((e) => {
      const rec = latestRecord(t, e.env);
      const identity = envIdentity(loaded.root, loaded.file.envs, m, e.env, diags);
      const key = verifyKey(closure, identity);
      keys.set(e.env, key);
      const status = envStatus(rec, key);
      return {
        env: e.env, ...pick(e, ["title", "manual", "run", "procedure"]), status, key,
        ...(Object.keys(identity).length ? { identity } : {}),
        ...(rec && status === "stale" ? { why: staleReasons(rec, closure, identity) } : {}),
        ...(rec ? { record: { result: rec.result, at: rec.at, by: rec.by, ...(rec.summary ? { summary: rec.summary } : {}), key: recordKey(rec) } } : {}),
      };
    });
    if (!m.isRoot && !STANDARD_MODULE_KINDS.has(m.manifest.kind))
      diags.info("module-kind-nonstandard", `kind '${m.manifest.kind}' is not a standard module kind (MOD-13)`, m.id);
    const view: ModInfo["view"] = {
      id: m.id, title: m.manifest.title, kind: m.manifest.kind, layer: m.isRoot ? "workspace" : m.manifest.layer,
      summary: m.manifest.summary ?? "", ...pick(m.manifest, ["description", "language"]),
      repo: m.repo, origin: m.isRoot ? "workspace" : inside(kit, m.dir) ? "devkit" : "content", path: m.path, parent: index.parent.get(m.id) ?? null, children: index.children.get(m.id) ?? [],
      provides: (m.manifest.provides ?? []).map((p) => ({ ...p })),
      requires: (m.manifest.requires ?? []).map((r) => ({ ...r, resolved: ifaces.has(r.interface) })),
      implements: [...(m.manifest.implements ?? [])],
      artifacts: h.artifacts.get(m.id)!,
      hash: h.hashes.get(m.id)!, closure,
      requirements: m.requirements.map((q) => ({ id: q.id, title: q.title, ...pick(q, ["text", "parent"]) })),
      tests: m.tests.map((tc) => ({
        id: tc.id, title: tc.title, env: tc.env, ...pick(tc, ["kind", "file", "function", "verifies", "setup", "checks"]),
        result: testResult(latestRecord(t, tc.env), tc.id, keys.get(tc.env) ?? closure),
      })),
      verify, status: moduleStatus(verify.map((v) => v.status)),
      entries: entryViews(m, diags),
      settings: settings.get(m.id) ?? {},
      approved: moduleApproved(m.marks, h.hashes.get(m.id)!),
      sinceApproval: sinceApproval(m.marks, h.artifacts.get(m.id)!),
      ...(() => {
        const d = readModuleDoc(m.dir, m.id, m.isRoot || m.isRepo);
        if (d?.legacy) diags.info("doc-readme-name", `the module doc is README.md; rename it ${m.id.split(".").at(-1)}.md (DOC-12)`, m.id);
        return d?.markdown ? { readme: d.markdown, readmeFile: d.file } : {};
      })(),
    };
    mods.set(m.id, { loaded: m, view });
  }
  return mods;
}

/** 7. Facets: authored first (file order), then derived (§3.1 order) unless an authored one has that id. */
function facetsStage(mods: Map<string, ModInfo>, ctx: Ctx, sketches: SketchReader, diags: Diagnostics): Record<string, ModuleView> {
  const facetIds = new Map<string, Set<string>>();
  for (const [id, info] of mods) facetIds.set(id, new Set([...info.loaded.facets.map((f) => f.data.id), ...derivedIds(info)]));
  const out: Record<string, ModuleView> = {};
  for (const id of [...mods.keys()].sort(cmp)) {
    const info = mods.get(id)!;
    const facets: FacetView[] = [];
    const seen = new Set<string>();
    for (const f of info.loaded.facets) {
      if (seen.has(f.data.id)) { diags.error("duplicate-facet-id", `${f.rel}: facet id '${f.data.id}' already used`, id); continue; }
      seen.add(f.data.id);
      // file name = <id>.facet.yaml, optionally with a numeric ordering prefix ("00-map.facet.yaml" for id "map")
      if (f.stem.replace(/^\d+-/, "") !== f.data.id && f.stem !== f.data.id)
        diags.warn("facet-id-mismatch", `${f.rel}: id '${f.data.id}' should match the file name`, id);
      facets.push(authoredFacet(f, info, ctx, facetIds, diags));
    }
    for (const d of derivedIds(info)) if (!seen.has(d)) facets.push(withSketch(deriveFacet(d, info, ctx), info.loaded, sketches, diags));
    let defaultFacet = info.loaded.manifest.default_facet;
    if (defaultFacet && !facets.some((f) => f.id === defaultFacet)) {
      diags.warn("unknown-default-facet", `default_facet '${defaultFacet}' does not exist`, id);
      defaultFacet = undefined;
    }
    defaultFacet ??= facets.find((f) => !f.derived)?.id ?? "overview";
    out[id] = { ...info.view, facets, defaultFacet };
  }
  return out;
}

function authoredFacet(
  f: LoadedModule["facets"][number], info: ModInfo, ctx: Ctx, facetIds: Map<string, Set<string>>, diags: Diagnostics,
): FacetView {
  const self = info.view.id;
  const where = f.rel;
  const raw = f.data;
  const nodesIn = (Array.isArray(raw.nodes) ? raw.nodes : []).filter((n) => n && typeof n.id === "string");
  const edgesIn = (Array.isArray(raw.edges) ? raw.edges : []).filter((e) => e && typeof e.from === "string" && typeof e.to === "string");
  if (!STANDARD_VIEWPOINTS.has(raw.viewpoint)) diags.info("custom-viewpoint", `${where}: viewpoint '${raw.viewpoint}' is not a standard one`, self);
  checkFacetTitle(raw.title ?? raw.id, raw.viewpoint, info.view, where, diags);

  const ids = new Set<string>();
  for (const n of nodesIn) {
    if (ids.has(n.id)) diags.error("duplicate-node-id", `${where}: node id '${n.id}' used twice`, self);
    ids.add(n.id);
  }
  const groups = new Set(nodesIn.filter((n) => n.kind === "group").map((n) => n.id));
  const nodes: NodeView[] = [];
  for (const n of nodesIn) {
    if (!STANDARD_NODE_KINDS.has(n.kind)) diags.warn("unknown-node-kind", `${where}: node '${n.id}' has non-standard kind '${n.kind}'`, self);
    // block text from markdown (SPEC §3, DOC-7)
    let doc: NodeView["doc"];
    if (typeof n.doc === "string" && n.doc) {
      const d = readDoc(info.loaded.dir, n.doc);
      if (d.markdown !== undefined) doc = { path: posixJoin(info.loaded.path, d.path), ...(d.anchor ? { anchor: d.anchor } : {}), markdown: d.markdown };
      else diags.warn("doc-missing", `${where}: node '${n.id}' doc '${n.doc}': ${d.missing}`, self);
    } else if (n.detail && n.kind !== "group") {
      diags.warn("inline-detail", `${where}: node '${n.id}' keeps its text inline; move it to markdown and point at it with doc: (DOC-7)`, self);
    }
    const h = nodeHash(n, edgesIn, doc?.markdown);
    const v: NodeView = {
      id: n.id, kind: n.kind, label: n.label, ...pick(n, ["detail", "source", "tags", "style"]), ...(doc ? { doc } : {}),
      hash: h, review: nodeReview(info.loaded.marks, raw.id, n.id, h),
    };
    if (n.group !== undefined) {
      if (groups.has(n.group)) v.group = n.group;
      else diags.error("unknown-group", `${where}: node '${n.id}' is in group '${n.group}', which is not a group node here`, self);
    }
    if (n.module !== undefined) {
      if (ctx.mods.has(n.module)) v.module = n.module;
      else diags.error("unresolved-drill-target", `${where}: node '${n.id}' points at unknown module '${n.module}'`, self);
    }
    if (n.facet !== undefined) {
      const ref = resolveFacetRef(n.facet, self, n.module);
      const [mod = "", fid = ""] = ref.split("#");
      if (facetIds.get(mod)?.has(fid)) {
        v.facet = ref;
        if (!v.module && mod !== self) v.module = mod;
      } else diags.error("unresolved-drill-target", `${where}: node '${n.id}' points at unknown facet '${n.facet}'`, self);
    }
    if (n.kind === "module" && v.module) {
      const target = ctx.mods.get(v.module)!;
      v.status = target.view.status;
      if (!v.doc && target.view.readme) v.doc = { path: posixJoin(target.loaded.path, target.view.readmeFile ?? "README.md"), markdown: target.view.readme };
    }
    nodes.push(v);
  }
  const edges = edgesIn.map((e, i) => {
    if (!ids.has(e.from) || !ids.has(e.to))
      diags.error("dangling-edge", `${where}: edge ${e.from} -> ${e.to} references a missing node`, self);
    if (!STANDARD_EDGE_KINDS.has(e.kind)) diags.warn("unknown-edge-kind", `${where}: edge ${e.from} -> ${e.to} has non-standard kind '${e.kind}'`, self);
    return { id: e.id ?? `e${i + 1}`, from: e.from, to: e.to, kind: e.kind, ...pick(e, ["label"]) };
  });
  checkDocDepth(nodes, info.view.settings.doc_depth, where, self, diags); // DOC-13
  checkComposition(nodes, raw.viewpoint, where, self, diags);             // DIA-22
  const layout = f.layout?.nodes && typeof f.layout.nodes === "object"
    ? Object.fromEntries(Object.entries(f.layout.nodes).filter(([, p]) => p && typeof p.x === "number").map(([k, p]) => [k, { x: p.x, y: p.y }]))
    : undefined;
  return {
    id: raw.id, viewpoint: raw.viewpoint, title: raw.title ?? raw.id, ...pick(raw, ["summary"]),
    derived: false, direction: raw.direction === "DOWN" ? "DOWN" : "RIGHT", nodes, edges, ...(layout ? { layout } : {}),
    ...(f.draft ? { draft: f.draft } : {}),
  };
}

/** "#id" = a facet of the module that owns this facet; "mod#id" is explicit; bare "id" = a facet of node.module (else own). */
export function resolveFacetRef(ref: string, self: string, nodeModule?: string): string {
  if (ref.startsWith("#")) return self + ref;
  return ref.includes("#") ? ref : `${nodeModule ?? self}#${ref}`;
}

const posixJoin = (a: string, b: string): string => (a ? path.posix.join(a, b) : b);

/** All feedback items from every module's feedback.yaml (SPEC §2.5), oldest first. */
function collectFeedback(modules: Map<string, LoadedModule>, diags: Diagnostics): Model["feedback"] {
  const out: Model["feedback"] = [];
  for (const m of modules.values()) {
    const f = m.feedback;
    if (!f) continue;
    if (f.module !== m.id) diags.warn("feedback-module-mismatch", `feedback.yaml says module '${f.module}'`, m.id);
    for (const it of Array.isArray(f.items) ? f.items : []) {
      if (it && typeof it.id === "string" && typeof it.text === "string") out.push({ ...it, module: m.id });
    }
  }
  return out.sort((a, b) => cmp(a.at, b.at) || cmp(a.id, b.id));
}

function pick<T extends object, K extends keyof T>(o: T, keys: K[]): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {};
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) out[k] = o[k];
  return out;
}

/** MOD-12: declared tasks and hooks, then one api entry per provided interface (SPEC §2). */
function entryViews(m: LoadedModule, diags: Diagnostics): EntryView[] {
  const out: EntryView[] = [];
  const seen = new Set<string>();
  for (const e of Array.isArray(m.manifest.entries) ? m.manifest.entries : []) {
    if (!e || (e.kind !== "task" && e.kind !== "hook") || typeof e.id !== "string") continue;
    if (seen.has(e.id)) { diags.error("duplicate-entry-id", `entry point '${e.id}' declared twice`, m.id); continue; }
    seen.add(e.id);
    out.push({ kind: e.kind, id: e.id, title: e.title ?? e.id, ...pick(e, ["summary", "period", "trigger", "runs"]) });
  }
  for (const p of m.manifest.provides ?? [])
    out.push({ kind: "api", id: p.id, title: p.title ?? p.id, ...(p.summary ? { summary: p.summary } : {}), interface: `${m.id}#${p.id}` });
  return out;
}

/**
 * DIA-21: a facet title is its viewpoint alone (the whole module) or `<Viewpoint> · <task|hook|api> <name>` (one
 * entry point); a runtime facet shows an entry point its module has (MOD-12). The name, or its first word, without
 * a trailing `(…)`, is matched against that kind's ids, titles and `runs`, and for an api its interface's operations.
 */
function checkFacetTitle(title: string, viewpoint: string, view: ModInfo["view"], where: string, diags: Diagnostics): void {
  const norm = (s: string) => s.trim().toLowerCase().replace(/[-_\s]+/g, " ");
  const vp = typeof viewpoint === "string" ? viewpoint : "";
  const Vp = vp.charAt(0).toUpperCase() + vp.slice(1);
  const m = /^(.+?) · (task|hook|api) (.+)$/.exec(String(title));
  if (norm(String(title)) !== norm(vp) && !(m && norm(m[1]!) === norm(vp)))
    diags.warn("facet-title-convention", `${where}: title '${title}' should be '${Vp}' or '${Vp} · <task|hook|api> <name>' (DIA-21)`, view.id);
  if (vp !== "runtime") return;
  if (!view.entries.length) {
    diags.warn("runtime-facet-no-entry", `${where}: a runtime facet shows a task, a hook or an api routine, and ${view.id} declares no entry point (MOD-12, DIA-21)`, view.id);
    return;
  }
  if (!m) return;
  const kind = m[2]!;
  const whole = m[3]!.split(" · ")[0]!.trim();
  const wanted = new Set([whole, whole.split(/\s+/)[0]!].map((x) => norm(x.replace(/\(.*\)$/, ""))));
  const names = view.entries.filter((e) => e.kind === kind).flatMap((e) => [e.id, e.title, e.runs ?? "",
    ...(e.kind === "api" ? (view.provides.find((p) => p.id === e.id)?.operations ?? []).map((o) => o.name) : [])]);
  if (!names.some((n) => n && wanted.has(norm(n.replace(/\(.*\)$/, "")))))
    diags.warn("runtime-facet-no-entry", `${where}: '${kind} ${whole}' is not an entry point of ${view.id} (${view.entries.map((e) => `${e.kind} ${e.id}`).join(", ")})`, view.id);
}

/** DIA-22: an overview or system facet shows composition; start, decision and end nodes are control flow. */
function checkComposition(nodes: NodeView[], viewpoint: string, where: string, module: string, diags: Diagnostics): void {
  if (viewpoint !== "overview" && viewpoint !== "system") return;
  const flow = nodes.filter((n) => n.kind === "start" || n.kind === "decision" || n.kind === "end").map((n) => `${n.id} (${n.kind})`);
  if (flow.length)
    diags.warn("composition-has-control-flow", `${where}: a ${viewpoint} facet shows composition; move ${flow.join(", ")} to a runtime facet of the module that runs it (DIA-22)`, module);
}

/** MOD-13: the standard module kinds; another kind is allowed and reported as info. */
export const STANDARD_MODULE_KINDS: ReadonlySet<string> = new Set(MODULE_KINDS);

/** `dir` is `base` or inside it (both absolute). */
function inside(base: string | null, dir: string): boolean {
  if (!base) return false;
  const rel = path.relative(base, dir);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}
