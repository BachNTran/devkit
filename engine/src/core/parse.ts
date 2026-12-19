// Parsing Dev Kit files: one Reader that turns YAML/JSON into data plus diagnostics (syntax, schema),
// and the loading of one module (manifest, requirements, test plan, facets, lock, traveler, feedback).
import fs from "node:fs";
import path from "node:path";
import fg from "fast-glob";
import YAML from "yaml";
import type { Diagnostics } from "./diag.ts";
import { listFiles, MODULE_FILE, toPosix } from "./discover.ts";
import type { LoadedModule } from "./loader.ts";
import { draftFile, feedbackFile, readReviews } from "./reviews.ts";
import type { SchemaName, SchemaValidator } from "./schema.ts";
import type { FacetDraft, FacetFile, FeedbackFile, LayoutFile, LockFile, ModuleManifest, Requirement, TestCase, TravelerFile } from "./types.ts";

export class Reader {
  readonly root: string;
  readonly diags: Diagnostics;
  readonly schemas: SchemaValidator;
  constructor(root: string, diags: Diagnostics, schemas: SchemaValidator) { this.root = root; this.diags = diags; this.schemas = schemas; }
  rel(file: string): string { return toPosix(path.relative(this.root, file)) || "."; }

  /** Parse a YAML/JSON file; report syntax and schema problems. Returns undefined if unreadable. */
  read<T>(file: string, schema: SchemaName | null, module?: string): T | undefined {
    let text: string;
    try { text = fs.readFileSync(file, "utf8"); } catch (e) {
      this.diags.error("read", `${this.rel(file)}: ${(e as Error).message}`, module);
      return undefined;
    }
    let data: unknown;
    if (file.endsWith(".json")) {
      try { data = JSON.parse(text); } catch (e) {
        this.diags.error("parse", `${this.rel(file)}: ${(e as Error).message}`, module);
        return undefined;
      }
    } else {
      const doc = YAML.parseDocument(text);
      if (doc.errors.length) {
        this.diags.error("parse", `${this.rel(file)}: ${doc.errors[0]!.message.split("\n")[0]!}`, module);
        return undefined;
      }
      data = doc.toJS();
    }
    if (schema) {
      for (const msg of this.schemas.check(schema, data)) this.diags.error("schema", `${this.rel(file)}: ${msg}`, module);
    }
    return data as T;
  }
}

/** The workspace file's `foundation:` path, read before schemas exist (default `foundation`). */
export function foundationPath(wsPath: string): string {
  try {
    const f = (YAML.parse(fs.readFileSync(wsPath, "utf8")) as { foundation?: unknown } | null)?.foundation;
    return typeof f === "string" && f.length > 0 ? f : "foundation";
  } catch { return "foundation"; }
}

export function loadModule(r: Reader, dir: string, repo: string): LoadedModule | undefined {
  const manifestFile = path.join(dir, MODULE_FILE);
  const raw = r.read<ModuleManifest>(manifestFile, "module");
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") {
    if (raw) r.diags.error("schema", `${r.rel(manifestFile)}: module has no id; skipped`);
    return undefined;
  }
  const manifest: ModuleManifest = {
    ...raw,
    title: String(raw.title ?? raw.id), kind: String(raw.kind ?? "module"), summary: String(raw.summary ?? ""),
    provides: Array.isArray(raw.provides) ? raw.provides.filter((p) => p && typeof p.id === "string") : [],
    requires: Array.isArray(raw.requires) ? raw.requires.filter((q) => q && typeof q.interface === "string") : [],
    implements: Array.isArray(raw.implements) ? raw.implements.filter((s) => typeof s === "string") : [],
    verify: Array.isArray(raw.verify) ? raw.verify.filter((v) => v && typeof v.env === "string") : [],
    artifacts: raw.artifacts && typeof raw.artifacts === "object" ? raw.artifacts : undefined,
  };
  const m: LoadedModule = {
    id: raw.id, dir, path: r.rel(dir), repo, parent: null, isRoot: false, isRepo: false,
    manifestFile, manifest, nestedDirs: [], requirements: [], tests: [], facets: [], marks: { devkit: 1, module: "", approvals: [] },
  };
  for (const f of roleFiles(r, m.id, dir, manifest, "requirements", "requirements.yaml")) {
    const d = r.read<{ requirements?: Requirement[] }>(f, "requirements", m.id);
    for (const q of asArray(d?.requirements)) if (q && typeof q.id === "string") m.requirements.push({ ...q, from: r.rel(f) });
  }
  for (const f of roleFiles(r, m.id, dir, manifest, "testplan", "testplan.yaml")) {
    const d = r.read<{ tests?: TestCase[] }>(f, "testplan", m.id);
    for (const t of asArray(d?.tests)) if (t && typeof t.id === "string") m.tests.push({ ...t, from: r.rel(f) });
  }
  loadFacets(r, m, path.join(dir, "facets"));
  const lockPath = path.join(dir, "module.lock.json");
  if (fs.existsSync(lockPath)) m.lock = r.read<LockFile>(lockPath, "lock", m.id);
  const travPath = path.join(dir, "traveler.json");
  if (fs.existsSync(travPath)) m.traveler = r.read<TravelerFile>(travPath, "traveler", m.id);
  const fbPath = feedbackFile(dir);
  if (fs.existsSync(fbPath)) m.feedback = r.read<FeedbackFile>(fbPath, "feedback", m.id);
  m.marks = { devkit: 1, module: m.id, approvals: readReviews(r.root)[m.id] ?? m.traveler?.approvals ?? [] };
  return m;
}

export function loadFacets(r: Reader, m: LoadedModule, facetsDir: string): void {
  for (const f of listFiles(facetsDir, /\.facet\.ya?ml$/)) {
    const data = r.read<FacetFile>(f, "facet", m.id);
    if (!data || typeof data !== "object") continue;
    const stem = path.basename(f).replace(/\.facet\.ya?ml$/, "");
    const id = typeof data.id === "string" ? data.id : stem;
    const layoutPath = path.join(facetsDir, `${id}.layout.json`);
    const layout = fs.existsSync(layoutPath) ? r.read<LayoutFile>(layoutPath, "layout", m.id) : undefined;
    const draftPath = draftFile(facetsDir, id);
    const draft = fs.existsSync(draftPath) ? r.read<FacetDraft>(draftPath, "draft", m.id) : undefined;
    m.facets.push({ file: f, rel: r.rel(f), data: { ...data, id }, stem, layout, ...(draft ? { draft } : {}) });
  }
}

/** Files of a role (globs from the manifest), or the conventional default file if the role is not declared. */
/** Globs that point outside the module (absolute, `..`) are ignored with the same warning as artifacts (finding 16). */
function roleFiles(r: Reader, id: string, dir: string, manifest: ModuleManifest, role: string, fallback: string): string[] {
  const globs = manifest.artifacts?.[role];
  if (Array.isArray(globs)) {
    const ok = globs.filter((g): g is string => typeof g === "string").filter((g) => {
      if (!path.isAbsolute(g) && !g.split("/").includes("..")) return true;
      r.diags.warn("artifact-outside-module", `artifacts.${role}: '${g}' points outside the module dir; ignored`, id);
      return false;
    });
    return fg.sync(ok, { cwd: dir, absolute: true, onlyFiles: true, followSymbolicLinks: false }).sort();
  }
  const f = path.join(dir, fallback);
  return fs.existsSync(f) ? [f] : [];
}

const asArray = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : []);
