// Static package of the hub (SPEC §5.1, WAY-11, WI-0017): one self-contained index.html (the viewer's
// static template with the model inlined) plus model.json, for the whole workspace or one repo.
// Opens from file:// with no server; regenerate it after a change.
import fs from "node:fs";
import path from "node:path";
import type { Built } from "../core/model.ts";
import type { Model } from "../core/types.ts";
import { ENGINE_DEVKIT_DIR } from "../core/versions.ts";
import { sourcesOf } from "../core/work.ts";
import { json, safeWrite, WriteError } from "./files.ts";

/** The viewer's static template: built with `npm run build:site` in viewer (no model bundled). */
export const DEFAULT_SITE_TEMPLATE = path.join(ENGINE_DEVKIT_DIR, "viewer", "dist-site", "index.html");
const MODEL_TAG = /<script id="devkit-model" type="application\/json">[\s\S]*?<\/script>/;

/** The model of one repo: its modules under the workspace root, its work, feedback and diagnostics. */
export function repoModel(model: Model, repoId: string): Model {
  const repo = model.workspace.repos.find((r) => r.id === repoId || r.module === repoId);
  if (!repo) throw new WriteError(`unknown repo '${repoId}' (repos: ${model.workspace.repos.map((r) => r.id).join(", ")})`);
  const keep = new Set(Object.values(model.modules).filter((m) => m.repo === repo.id).map((m) => m.id));
  keep.add(model.workspace.root);
  const modules: Model["modules"] = {};
  for (const id of Object.keys(model.modules)) {
    if (!keep.has(id)) continue;
    const m = structuredClone(model.modules[id]!);
    m.children = m.children.filter((c) => keep.has(c));
    for (const f of m.facets)
      for (const n of f.nodes) {
        // a drill into a module that is not in the package would lead nowhere: keep the block, drop the link
        if (n.module && !keep.has(n.module)) delete n.module;
        if (n.facet && !keep.has(n.facet.split("#")[0]!)) delete n.facet;
      }
    modules[id] = m;
  }
  const items = model.work.items.filter((i) => i.repo === repo.id || (i.touches ?? []).some((t) => keep.has(t) && t !== model.workspace.root));
  const relIds = new Set(items.map((i) => i.release).filter(Boolean));
  const releases = model.work.releases.filter((r) => r.repo === repo.id || relIds.has(r.id));
  const root = model.modules[repo.module];
  return {
    ...model,
    workspace: { ...model.workspace, title: root?.title ?? repo.id, ...(root?.summary ? { summary: root.summary } : {}), repos: [repo] },
    modules,
    work: { items, releases, sources: sourcesOf(items) },
    diagnostics: model.diagnostics.filter((d) => d.module && keep.has(d.module)),
    feedback: model.feedback.filter((f) => keep.has(f.module)),
  };
}

/** The template with the model inlined; `<` is escaped so no text in the model can close the script tag. */
export function inlineModel(template: string, model: Model): string {
  const tag = `<script id="devkit-model" type="application/json">${JSON.stringify(model).replace(/</g, "\\u003c")}</script>`;
  if (MODEL_TAG.test(template)) return template.replace(MODEL_TAG, () => tag);
  // before the last </body>: the bundled scripts sit in <head> and may hold "</head>" in a string
  const at = template.lastIndexOf("</body>");
  if (at < 0) throw new WriteError("site template has no </body>");
  return template.slice(0, at) + tag + template.slice(at);
}

export interface SiteResult { dir: string; repo: string | null; modules: number; files: string[] }

/** Write `<out>/index.html` and `<out>/model.json`. Default out: `<repo>/build/site`, or `build/site` for the workspace. */
export function writeSite(built: Built, opts: { repo?: string; out?: string; template?: string } = {}): SiteResult {
  const templateFile = opts.template ?? DEFAULT_SITE_TEMPLATE;
  if (!fs.existsSync(templateFile))
    throw new WriteError(`no site template at ${templateFile} (build it: npm --prefix viewer run build:site)`);
  const model = opts.repo ? repoModel(built.model, opts.repo) : built.model;
  const repo = opts.repo ? model.workspace.repos[0] : undefined;
  const dir = path.resolve(opts.out ?? path.join(built.root, repo ? repo.path : "", "build", "site"));
  const html = inlineModel(fs.readFileSync(templateFile, "utf8"), model);
  const [indexFile, modelFile] = [path.join(dir, "index.html"), path.join(dir, "model.json")];
  const files = [indexFile, modelFile];
  fs.mkdirSync(dir, { recursive: true });
  safeWrite(dir, indexFile, html);
  safeWrite(dir, modelFile, json(model));
  return { dir, repo: repo?.id ?? null, modules: Object.keys(model.modules).length, files };
}
