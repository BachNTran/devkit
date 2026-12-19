// Derived facets (SPEC §3.1): machine truth generated from manifests, never hand-drawn.
import { cmp } from "./diag.ts";
import { nodeHash } from "./hash.ts";
import path from "node:path";
import { readConfined } from "./artifact.ts";
import type { LoadedModule, RepoInfo } from "./loader.ts";
import type { EdgeView, FacetView, InterfaceDecl, ModuleView, NodeView, Release, Requirement, WorkItem } from "./types.ts";

/** Everything derivation needs, computed by model.ts before facets are built. */
export interface ModInfo {
  loaded: LoadedModule;
  view: Omit<ModuleView, "facets" | "defaultFacet">;
}
export interface Ctx {
  mods: Map<string, ModInfo>;
  ifaces: Map<string, { module: string; decl: InterfaceDecl }>;   // "<module>#<iface>" -> provider
  reqs: Map<string, { module: string; req: Requirement }>;        // requirement id -> owner
  work: { items: WorkItem[]; releases: Release[] };
  repos: RepoInfo[];
}

export const DERIVED_ORDER = ["overview", "interfaces", "requirements", "tests", "anatomy", "deliverables", "system", "work"] as const;

/** Ids of the derived facets a module would get (before authored facets override them). */
export function derivedIds(m: ModInfo): string[] {
  const v = m.view;
  return DERIVED_ORDER.filter((id) => {
    switch (id) {
      case "interfaces": return v.provides.length + v.requires.length + v.implements.length > 0;
      case "requirements": return v.requirements.length > 0;
      case "tests": return v.tests.length > 0;
      case "work": return m.loaded.isRoot;
      case "system": return m.loaded.isRoot;
      case "deliverables": return m.loaded.isRepo;
      default: return true;
    }
  });
}

export function deriveFacet(id: string, m: ModInfo, ctx: Ctx): FacetView {
  const b = new Builder();
  switch (id) {
    case "overview": m.view.children.length ? overviewComposite(b, m, ctx) : interfaceStar(b, m, ctx, false); break;
    case "interfaces": interfaceStar(b, m, ctx, true); break;
    case "requirements": requirements(b, m, ctx); break;
    case "tests": tests(b, m, ctx); break;
    case "anatomy": anatomy(b, m); break;
    case "work": work(b, ctx); break;
    case "system": system(b, m, ctx); break;
    case "deliverables": deliverables(b, m, ctx); break;
  }
  const meta = TITLES[id] ?? { title: id, direction: "RIGHT", summary: undefined };
  return { id, viewpoint: id, title: meta.title, summary: meta.summary, derived: true, direction: meta.direction, ...b.done() };
}

const TITLES: Record<string, { title: string; direction: "RIGHT" | "DOWN"; summary: string }> = {
  overview: { title: "Overview", direction: "RIGHT", summary: "Structure and context: child modules and interface wiring (derived)." },
  interfaces: { title: "Interfaces (ICD)", direction: "RIGHT", summary: "Interfaces provided, required and implemented, with operations (derived)." },
  requirements: { title: "Requirements & traceability", direction: "DOWN", summary: "Requirements, their parents and the tests that verify them (derived)." },
  tests: { title: "Tests & verification", direction: "RIGHT", summary: "Test cases per verification environment with current results (derived)." },
  anatomy: { title: "Anatomy (files)", direction: "DOWN", summary: "Artifact files by role with content hashes (derived)." },
  system: { title: "System", direction: "RIGHT", summary: "The whole workspace on one canvas: repos, their containers and modules, wired by the interfaces they use (derived)." },
  deliverables: { title: "Deliverables & records", direction: "RIGHT", summary: "What this repo ships (artifacts with role deliverable) and its record trail: releases, versions, reports, approvals, travelers (derived)." },
  work: { title: "Work & releases", direction: "RIGHT", summary: "Releases, their work items and the modules they touch (derived)." },
};

// ---------- builder ----------

class Builder {
  private nodes = new Map<string, Omit<NodeView, "hash" | "review">>();
  private edges = new Map<string, EdgeView>();
  node(n: Omit<NodeView, "hash" | "review">): string {
    if (!this.nodes.has(n.id)) this.nodes.set(n.id, n);
    return n.id;
  }
  has(id: string) { return this.nodes.has(id); }
  edge(from: string, to: string, kind: string, label?: string): void {
    const key = `${from}>${to}:${kind}`;
    const e = this.edges.get(key);
    if (!e) this.edges.set(key, { id: key, from, to, kind, ...(label ? { label } : {}) });
    else if (label && !(e.label ?? "").split(", ").includes(label)) e.label = e.label ? `${e.label}, ${label}` : label;
  }
  done(): { nodes: NodeView[]; edges: EdgeView[] } {
    const edges = [...this.edges.values()];
    const nodes = [...this.nodes.values()].map((n) => { const { doc, ...rest } = n; return { ...n, hash: nodeHash(rest, edges, doc?.markdown), review: "n/a" as const }; });
    return { nodes, edges };
  }
}

const moduleNode = (b: Builder, ctx: Ctx, id: string, nodeId = `mod:${id}`, tags?: string[]): string => {
  const t = ctx.mods.get(id)!.view;
  return b.node({ id: nodeId, kind: "module", label: t.title, detail: t.summary || undefined, module: id, status: t.status,
    ...(tags ? { tags } : {}), data: { kind: t.kind, layer: t.layer } });
};

function opsDetail(decl: InterfaceDecl | undefined, extra?: string): string | undefined {
  const parts: string[] = [];
  if (extra) parts.push(extra);
  if (decl?.summary) parts.push(decl.summary);
  if (decl?.header) parts.push(`Header: \`${decl.header}\``);
  if (decl?.operations?.length) parts.push(decl.operations.map((o) => `- \`${o.signature ?? o.name}\`${o.summary ? ` — ${o.summary}` : ""}`).join("\n"));
  return parts.length ? parts.join("\n\n") : undefined;
}

/** Interface node keyed by its full ref; drillable to the module that defines it. */
function ifaceNode(b: Builder, ctx: Ctx, ref: string, tags: string[], withOps: boolean, extra?: string, style?: NodeView["style"]): string {
  const id = `iface:${ref}`;
  if (b.has(id)) return id;
  const [mod, iface] = ref.split("#");
  const found = ctx.ifaces.get(ref);
  return b.node({
    id, kind: "interface", label: iface ?? ref, detail: withOps ? opsDetail(found?.decl, extra) : (found?.decl.summary ?? extra),
    ...(mod && ctx.mods.has(mod) && !tags.includes("provided") ? { module: mod } : {}), tags: found ? tags : [...tags, "unresolved"], ...(style ? { style } : {}),
    data: { ref, ...(found?.decl.operations ? { operations: found.decl.operations } : {}), ...(found?.decl.header ? { header: found.decl.header } : {}) },
  });
}

// ---------- overview / interfaces ----------

/** Leaf overview and the interfaces facet: the module in the centre with its interfaces around it. */
function interfaceStar(b: Builder, m: ModInfo, ctx: Ctx, withOps: boolean): void {
  const v = m.view;
  const self = b.node({ id: "self", kind: "module", label: v.title, detail: v.summary || undefined, status: v.status, data: { kind: v.kind, layer: v.layer } });
  // MOD-12: an api entry point is a provided interface; tasks and hooks point at the module they run in
  for (const p of v.provides) b.edge(self, ifaceNode(b, ctx, `${v.id}#${p.id}`, ["provided", "api"], withOps, undefined, ENTRY_STYLE.api), "provides");
  entryNodes(b, v, self);
  if (!withOps) toolNodes(b, m);
  for (const r of v.requires) b.edge(self, ifaceNode(b, ctx, r.interface, ["required", "external"], withOps, r.summary), "uses", r.as);
  for (const ref of v.implements) b.edge(self, ifaceNode(b, ctx, ref, ["implemented", "external"], withOps), "provides", "implements");
}

/** Composite overview: one drillable node per child, wired through the interfaces they require/implement. */
function overviewComposite(b: Builder, m: ModInfo, ctx: Ctx): void {
  const v = m.view;
  for (const c of [...v.children].sort(cmp)) moduleNode(b, ctx, c);
  for (const p of v.provides) ifaceNode(b, ctx, `${v.id}#${p.id}`, ["provided"], false);
  for (const r of v.requires) ifaceNode(b, ctx, r.interface, ["required", "external"], false, r.summary);
  entryNodes(b, v);
  toolNodes(b, m);

  // Which direct child (if any) contains module `id`?
  const childOf = (id: string): string | null => {
    let cur: string | null = id;
    while (cur) {
      const parent: string | null = ctx.mods.get(cur)?.view.parent ?? null;
      if (parent === v.id) return cur;
      cur = parent;
    }
    return null;
  };
  const subtree = (id: string): string[] => [id, ...(ctx.mods.get(id)?.view.children ?? []).flatMap(subtree)];
  for (const c of [...v.children].sort(cmp)) {
    // a child's wiring includes everything inside it (a repo "uses" what its modules require)
    const links = subtree(c).flatMap((id) => {
      const cv = ctx.mods.get(id)!.view;
      return [
        ...cv.requires.map((r) => ({ ref: r.interface, kind: "uses", label: id === c ? r.as ?? r.interface.split("#")[1] : r.interface.split("#")[1] })),
        ...cv.implements.map((ref) => ({ ref, kind: "provides", label: ref.split("#")[1] })),
      ];
    });
    for (const l of links) {
      const target = l.ref.split("#")[0]!;
      const inside = ctx.mods.has(target) ? childOf(target) : null;
      if (inside === c) continue;                       // wiring internal to that child
      if (inside) b.edge(`mod:${c}`, `mod:${inside}`, l.kind, l.label);
      else if (target === v.id) b.edge(`mod:${c}`, ifaceNode(b, ctx, l.ref, ["provided"], false), l.kind, l.label);
      else b.edge(`mod:${c}`, ifaceNode(b, ctx, l.ref, ["external"], false), l.kind, l.label);
    }
  }
}

// ---------- entry points (MOD-12) and tools (WI-0026) ----------

/** The same look for an entry point kind everywhere (MOD-12, DIA-11); values from the facet schema's style set. */
export const ENTRY_STYLE: Record<"task" | "hook" | "api", NonNullable<NodeView["style"]>> = {
  task: { shape: "pill", icon: "timer", accent: "teal" },
  hook: { shape: "hexagon", icon: "zap", accent: "amber" },
  api: { icon: "plug" },
};

function entryNodes(b: Builder, v: ModInfo["view"], self?: string): void {
  for (const e of v.entries) {
    if (e.kind === "api") continue; // drawn as the provided interface
    const when = e.kind === "task" ? (e.period ? `Runs: ${e.period}` : undefined) : `Fires on: ${e.trigger}`;
    const detail = [e.summary, when, e.runs ? `Calls \`${e.runs}\`` : undefined].filter(Boolean).join("\n\n") || undefined;
    const id = b.node({ id: `entry:${e.id}`, kind: e.kind, label: e.title, detail, style: ENTRY_STYLE[e.kind], tags: ["entry", e.kind], data: { ...e } });
    if (self) b.edge(id, self, e.kind === "task" ? "flow" : "event", e.kind === "task" ? e.period : e.trigger);
  }
}

/** The leading comment of a script: what it does, in its author's words (at most 8 lines). */
export function toolSummary(moduleDir: string, rel: string): string | undefined {
  let text: string;
  try { text = readConfined(moduleDir, rel, 4000).buf.toString("utf8"); } catch { return undefined; } // same guard as the code view
  const out: string[] = [];
  let block = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!out.length && !block && line.startsWith("#!")) continue;
    if (block) { const end = line.includes("*/"); out.push(line.replace(/\*\/.*$/, "").replace(/^\*\s?/, "")); if (end) break; continue; }
    if (line.startsWith("/*")) { block = !line.includes("*/"); out.push(line.replace(/^\/\*+\s?/, "").replace(/\*\/.*$/, "")); if (!block) break; continue; }
    const m = /^(#|\/\/|--|;|rem\b)\s?(.*)$/i.exec(line);
    if (m) { out.push(m[2] ?? ""); continue; }
    if (!line && !out.length) continue;
    break;
  }
  const s = out.map((l) => l.trimEnd()).filter((l, i, a) => l || (i > 0 && a[i - 1])).slice(0, 8).join("\n").trim();
  return s || undefined;
}

/** WI-0026: a module's tools (artifacts with role `tools`) as blocks you can open; the text is the script's own header. */
function toolNodes(b: Builder, m: ModInfo): void {
  const tools = m.view.artifacts.filter((a) => a.role === "tools");
  if (!tools.length) return;
  b.node({ id: "tools", kind: "group", label: "Tools" });
  for (const a of tools)
    b.node({ id: `tool:${a.path}`, kind: "tool", label: path.basename(a.path), detail: toolSummary(m.loaded.dir, a.path),
      group: "tools", source: [a.path], style: { icon: "terminal", accent: "sand" }, data: { role: a.role, path: a.path, sha256: a.sha256 } });
}

// ---------- requirements ----------

function reqNode(b: Builder, ctx: Ctx, reqId: string, home: string): string {
  const id = `req:${reqId}`;
  if (b.has(id)) return id;
  const found = ctx.reqs.get(reqId);
  if (!found) return b.node({ id, kind: "requirement", label: reqId, tags: ["unresolved"], data: { module: null } });
  const q = found.req;
  const external = found.module !== home;
  return b.node({
    id, kind: "requirement", label: `${q.id}: ${q.title}`, detail: q.text,
    ...(external ? { module: found.module, tags: ["external"] } : {}),
    data: { text: q.text, parent: q.parent, module: found.module },
  });
}

function testNode(b: Builder, m: ModInfo, t: ModuleView["tests"][number], group?: string): string {
  return b.node({
    id: `tc:${t.id}`, kind: "test", label: `${t.id}: ${t.title}`, detail: t.setup, status: t.result,
    ...(group ? { group } : {}), ...(t.file ? { source: [t.file] } : {}),
    data: { env: t.env, kind: t.kind, file: t.file, function: t.function, setup: t.setup, checks: t.checks, verifies: t.verifies, result: t.result },
  });
}

function requirements(b: Builder, m: ModInfo, ctx: Ctx): void {
  const v = m.view;
  const own = new Set(v.requirements.map((q) => q.id));
  for (const q of v.requirements) reqNode(b, ctx, q.id, v.id);
  for (const q of v.requirements) if (q.parent) b.edge(`req:${q.id}`, reqNode(b, ctx, q.parent, v.id), "traces");
  // traceability down: requirements elsewhere whose parent is one of ours
  for (const [id, { module, req }] of [...ctx.reqs.entries()].sort((a, b2) => cmp(a[0], b2[0]))) {
    if (module !== v.id && req.parent && own.has(req.parent)) b.edge(reqNode(b, ctx, id, v.id), `req:${req.parent}`, "traces");
  }
  for (const t of v.tests) {
    const tn = testNode(b, m, t);
    for (const r of t.verifies ?? []) b.edge(tn, reqNode(b, ctx, r, v.id), "verifies");
  }
}

// ---------- tests ----------

function tests(b: Builder, m: ModInfo, ctx: Ctx): void {
  const v = m.view;
  const envs = [...v.verify.map((e) => e.env), ...v.tests.map((t) => t.env)].filter((e, i, a) => a.indexOf(e) === i);
  for (const env of envs) {
    const e = v.verify.find((x) => x.env === env);
    b.node({
      id: `env:${env}`, kind: "group", label: e?.title ?? env, status: e?.status ?? "unknown",
      detail: e ? (e.manual ? `Manual procedure: ${e.procedure ?? "(none)"}` : e.run ? `\`${e.run}\`` : undefined) : "Unknown verify env",
      ...(e ? {} : { tags: ["unresolved"] }),
      data: { env, manual: e?.manual ?? false, run: e?.run, procedure: e?.procedure, status: e?.status, record: e?.record },
    });
  }
  for (const t of v.tests) {
    const tn = testNode(b, m, t, `env:${t.env}`);
    for (const r of t.verifies ?? []) b.edge(tn, reqNode(b, ctx, r, v.id), "verifies");
  }
}

// ---------- anatomy ----------

function anatomy(b: Builder, m: ModInfo): void {
  const v = m.view;
  // groups in manifest role order (manifest first), files sorted by path inside each
  const present = new Set(v.artifacts.map((a) => a.role));
  const roles = ["manifest", ...Object.keys(m.loaded.manifest.artifacts ?? {}), ...present].filter((r, i, a) => present.has(r) && a.indexOf(r) === i);
  for (const role of roles) b.node({ id: `role:${role}`, kind: "group", label: role });
  for (const a of v.artifacts)
    b.node({ id: `file:${a.path}`, kind: "artifact", label: a.path, group: `role:${a.role}`, source: [a.path], data: { role: a.role, sha256: a.sha256, path: a.path } });
  const rec = m.loaded;
  const extra: [string, string, unknown][] = [];
  if (rec.lock) extra.push(["module.lock.json", "lock", rec.lock.hash]);
  if (rec.traveler) extra.push(["traveler.json", "traveler", undefined]);
  if (extra.length) b.node({ id: "role:records", kind: "group", label: "engine records" });
  for (const [p, role, hash] of extra)
    b.node({ id: `file:${p}`, kind: "artifact", label: p, group: "role:records", tags: ["record"], data: { role, sha256: hash ?? null, path: p } });
}

// ---------- deliverables and records (repo modules, WI-0025) ----------

function deliverables(b: Builder, m: ModInfo, ctx: Ctx): void {
  const v = m.view;
  const repo = ctx.repos.find((r) => r.module === v.id);
  const inRepo = [...ctx.mods.values()].map((x) => x.view).filter((x) => x.repo === v.repo).sort((a, c) => cmp(a.id, c.id));
  b.node({ id: "ships", kind: "group", label: "Ships", detail: "Artifacts with role `deliverable` in this repo's modules." });
  for (const x of inRepo)
    for (const a of x.artifacts.filter((f) => f.role === "deliverable"))
      b.node({ id: `ship:${x.id}/${a.path}`, kind: "artifact", label: a.path, group: "ships", source: x.id === v.id ? [a.path] : undefined,
        ...(x.id !== v.id ? { module: x.id } : {}), tags: ["deliverable"], data: { role: a.role, path: a.path, sha256: a.sha256, module: x.id } });
  b.node({ id: "records", kind: "group", label: "Records" });
  const rels = ctx.work.releases.filter((r) => r.repo === v.repo);
  for (const r of rels) b.node({ id: `rel:${r.id}`, kind: "release", label: `${r.id}: ${r.title}`, detail: r.goal, status: r.status, group: "records", data: { ...r } });
  for (const ver of repo?.versions ?? []) {
    const n = Object.keys(ver.data.modules ?? {}).length;
    const id = b.node({ id: `ver:${ver.data.version}`, kind: "data", label: `version ${ver.data.version}`, group: "records",
      detail: `${n} module hashes, recorded ${ver.data.at}${ver.data.by ? ` by ${ver.data.by}` : ""}`, style: { icon: "flag" }, data: { ...ver.data, path: ver.rel } });
    const rel = rels.find((r) => r.id === `R-${ver.data.version}`);
    if (rel) b.edge(`rel:${rel.id}`, id, "traces", "version");
  }
  for (const f of repo?.reports ?? []) {
    const stem = path.basename(f).replace(/\.md$/, "");
    const id = b.node({ id: `report:${stem}`, kind: "doc", label: `report ${stem}`, group: "records", data: { path: path.relative(m.loaded.dir, f).split(path.sep).join("/") } });
    if (b.has(`rel:${stem}`)) b.edge(`rel:${stem}`, id, "traces", "report");
  }
  const approved = inRepo.filter((x) => x.approved).map((x) => x.id);
  const travelled = inRepo.filter((x) => ctx.mods.get(x.id)!.loaded.traveler).map((x) => x.id);
  b.node({ id: "approvals", kind: "data", label: `approvals: ${approved.length} of ${inRepo.length} modules`, group: "records", style: { icon: "shield" },
    detail: approved.length ? approved.join(", ") : "No module approved yet.", data: { approved } });
  b.node({ id: "travelers", kind: "data", label: `travelers: ${travelled.length} of ${inRepo.length} modules`, group: "records", style: { icon: "file" },
    detail: travelled.length ? travelled.join(", ") : "No verification records yet.", data: { modules: travelled } });
}

// ---------- work (root only) ----------

function work(b: Builder, ctx: Ctx): void {
  for (const r of ctx.work.releases)
    b.node({ id: `rel:${r.id}`, kind: "release", label: `${r.id}: ${r.title}`, detail: r.goal, status: r.status, data: { ...r } });
  // WRK-10: items grouped by topic
  const topics = [...new Set(ctx.work.items.map((it) => it.topic).filter((t): t is string => typeof t === "string" && !!t))].sort();
  for (const t of topics) b.node({ id: `topic:${t}`, kind: "group", label: t, data: { topic: t } });
  for (const it of ctx.work.items) {
    const group = typeof it.topic === "string" && it.topic ? `topic:${it.topic}` : undefined;
    b.node({ id: `wi:${it.id}`, kind: "workitem", label: `${it.id}: ${it.title}`, detail: it.summary, status: it.status, ...(group ? { group } : {}), data: { ...it } });
  }
  for (const r of ctx.work.releases)
    for (const id of r.items ?? []) if (b.has(`wi:${id}`)) b.edge(`rel:${r.id}`, `wi:${id}`, "contains");
  for (const it of ctx.work.items)
    for (const mod of it.touches ?? []) if (ctx.mods.has(mod)) b.edge(`wi:${it.id}`, moduleNode(b, ctx, mod), "traces", "touches");
}

// ---------- system (root only, DIA-14) ----------

/**
 * The whole workspace on one canvas: every module with children is a container (`group` node
 * `box:<id>`, drillable), every leaf a rich card (`module` node `mod:<id>`) whose `data` carries its
 * rows: kind, layer, version (repo modules), provides, requires, implements, tests passed/total.
 * Leaves are wired by `uses` edges from a requirer to the module that implements the interface,
 * else the one that defines it.
 */
function system(b: Builder, m: ModInfo, ctx: Ctx): void {
  const isBox = (id: string) => (ctx.mods.get(id)?.view.children.length ?? 0) > 0;
  const nodeOf = (id: string) => (isBox(id) ? `box:${id}` : `mod:${id}`);
  const leaves: string[] = [];
  const walk = (id: string, group?: string): void => {
    const info = ctx.mods.get(id);
    if (!info) return;
    const v = info.view;
    const version = info.loaded.isRepo ? (info.loaded.manifest as { version?: unknown }).version : undefined;
    const data = {
      kind: v.kind, layer: v.layer, ...(typeof version === "string" ? { version } : {}), ...(info.loaded.isRepo ? { repo: true } : {}),
      provides: v.provides.map((p) => p.id), requires: v.requires.map((r) => r.interface),
      implements: v.implements, tests: { pass: v.tests.filter((t) => t.result === "pass").length, total: v.tests.length },
    };
    const base = { label: v.title, module: id, status: v.status, ...(group ? { group } : {}), data };
    if (isBox(id)) {
      b.node({ id: `box:${id}`, kind: "group", ...base });
      for (const c of [...v.children].sort(cmp)) walk(c, `box:${id}`);
    } else {
      b.node({ id: `mod:${id}`, kind: "module", detail: v.summary || undefined, ...base });
      leaves.push(id);
    }
  };
  for (const c of [...m.view.children].sort(cmp)) walk(c);
  const implementers = new Map<string, string[]>();
  for (const [id, info] of ctx.mods) for (const ref of info.view.implements) implementers.set(ref, [...(implementers.get(ref) ?? []), id]);
  for (const id of leaves) {
    for (const r of ctx.mods.get(id)!.view.requires) {
      const targets = implementers.get(r.interface) ?? [ctx.ifaces.get(r.interface)?.module].filter((x): x is string => !!x);
      for (const t of targets) if (t !== id && ctx.mods.has(t) && t !== m.view.id) b.edge(`mod:${id}`, nodeOf(t), "uses", r.interface.split("#")[1] ?? r.interface);
    }
  }
}
