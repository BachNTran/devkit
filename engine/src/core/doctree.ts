// The docs tree (SPEC §5.4, DOC-14): how the owner arranges the docs. One `docs.tree.yaml` at the workspace
// root and one at each repo root; repo trees nest in the workspace tree (where it names them, else after it);
// every doc no tree places goes to an Unsorted group. Pure: reads files, writes nothing.
import fs from "node:fs";
import path from "node:path";
import type { Diagnostics } from "./diag.ts";
import { slug } from "./docs.ts";
import { Reader } from "./parse.ts";
import type { LoadedWorkspace } from "./loader.ts";
import type { SchemaValidator } from "./schema.ts";
import type { DocsGroup, DocsLeaf, DocsNode, DocsTreeFile, DocsTreeNode, ModuleView } from "./types.ts";

export const DOCS_TREE_FILE = "docs.tree.yaml";
export const WORKSPACE_TREE = "workspace";
const MAX_DOC = 1_000_000;

/** One tree file: which tree it is ("workspace" or a repo id), its dir, and its path relative to the workspace root. */
export interface TreeSource { tree: string; dir: string; rel: string }

/** Where every tree file lives: the workspace's, then each repo's in workspace file order. */
export function treeSources(loaded: Pick<LoadedWorkspace, "root" | "repos">): TreeSource[] {
  const at = (tree: string, dir: string): TreeSource => ({ tree, dir, rel: path.relative(loaded.root, path.join(dir, DOCS_TREE_FILE)).split(path.sep).join("/") });
  return [at(WORKSPACE_TREE, loaded.root), ...loaded.repos.map((r) => at(r.id, r.dir))];
}

/**
 * A group's id: its own `id`, else its title as a slug, made unique in its file with -2, -3 ... in file order.
 * The writer uses the same ids, so what the hub shows is what it edits.
 */
export function groupIds(items: DocsTreeNode[]): Map<DocsTreeNode, string> {
  const ids = new Map<DocsTreeNode, string>();
  const used = new Set<string>();
  const walk = (list: DocsTreeNode[]) => {
    for (const n of list) {
      if (!("group" in n)) continue;
      const base = n.id ?? (slug(String(n.group)).replace(/[^a-z0-9-]/g, "") || "group");
      let id = base;
      for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
      used.add(id);
      ids.set(n, id);
      walk(Array.isArray(n.items) ? n.items : []);
    }
  };
  walk(items);
  return ids;
}

/** A doc path of a tree, resolved: inside the tree's dir (symlinks too), a regular .md file. Else why not. */
export function resolveDocPath(dir: string, doc: string): { file: string } | { problem: string } {
  if (typeof doc !== "string" || !doc.endsWith(".md")) return { problem: "is not a markdown file" };
  const file = path.resolve(dir, doc);
  const real = (p: string) => { try { return fs.realpathSync(p); } catch { return null; } };
  const base = real(dir) ?? dir;
  const target = real(file);
  if (!target) return { problem: "file not found" };
  const rel = path.relative(base, target);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return { problem: "points outside the tree's dir" };
  if (!fs.statSync(target).isFile()) return { problem: "is not a file" };
  return { file };
}

const heading = (md: string): string | undefined => /^#\s+(.+?)\s*#*\s*$/m.exec(md)?.[1];

/** Build the docs tree of the model from the tree files and the modules' docs (module doc, `docs` artifacts). */
export function buildDocs(loaded: LoadedWorkspace, modules: Record<string, ModuleView>, schemas: SchemaValidator, diags: Diagnostics): DocsNode[] {
  const root = loaded.root;
  const r = new Reader(root, diags, schemas);
  const byPath = Object.values(modules).sort((a, b) => b.path.length - a.path.length); // deepest first
  const ownerOf = (rel: string) => byPath.find((m) => m.path === "" || rel === m.path || rel.startsWith(m.path + "/"))?.id ?? "workspace";
  const readmeOf = new Map(Object.values(modules).filter((m) => m.readmeFile).map((m) => [(m.path ? `${m.path}/` : "") + m.readmeFile, m]));
  const placed = new Set<string>();

  /** A leaf for a workspace-relative path; reads the file unless it is its module's own doc. */
  const leaf = (rel: string, tree: string | null, title?: string): DocsLeaf | undefined => {
    const doc = readmeOf.get(rel);
    let markdown: string | undefined;
    if (!doc) {
      try {
        const file = path.join(root, rel);
        if (fs.statSync(file).size > MAX_DOC) { diags.warn("docs-tree-missing", `${rel}: over ${MAX_DOC} bytes, left out of the docs tree`); return undefined; }
        markdown = fs.readFileSync(file, "utf8").trim();
      } catch { return undefined; }
    }
    const text = doc?.readme ?? markdown ?? "";
    return { kind: "doc", path: rel, title: title ?? heading(text) ?? path.posix.basename(rel, ".md"), module: ownerOf(rel), tree, ...(markdown !== undefined ? { markdown } : {}) };
  };

  const sources = treeSources(loaded);
  const files = new Map<string, DocsTreeFile | undefined>();
  for (const s of sources) {
    const file = path.join(s.dir, DOCS_TREE_FILE);
    files.set(s.tree, fs.existsSync(file) ? r.read<DocsTreeFile>(file, "docstree") : undefined);
  }
  const repoTitle = (id: string): string => {
    const t = files.get(id)?.title;
    const mod = loaded.repos.find((x) => x.id === id)?.module;
    return typeof t === "string" && t ? t : (mod && modules[mod]?.title) || id;
  };
  const shownRepos = new Set<string>();

  /** The nodes of one tree file's list. */
  const nodes = (src: TreeSource, items: unknown, ids: Map<DocsTreeNode, string>): DocsNode[] => {
    const out: DocsNode[] = [];
    for (const n of Array.isArray(items) ? (items as DocsTreeNode[]) : []) {
      if (!n || typeof n !== "object") continue;
      if ("doc" in n && typeof n.doc === "string") {
        const res = resolveDocPath(src.dir, n.doc);
        if ("problem" in res) { diags.warn("docs-tree-missing", `${src.rel}: doc '${n.doc}' ${res.problem}`); continue; }
        const rel = path.relative(root, res.file).split(path.sep).join("/");
        if (placed.has(`${src.tree}\0${rel}`)) { diags.warn("docs-tree-duplicate", `${src.rel}: doc '${n.doc}' is placed twice; the first place is kept`); continue; }
        placed.add(`${src.tree}\0${rel}`);
        placed.add(rel);
        const l = leaf(rel, src.tree, typeof n.title === "string" ? n.title : undefined);
        if (l) out.push(l);
      } else if ("group" in n && typeof n.group === "string") {
        out.push({ kind: "group", id: ids.get(n)!, title: n.group, tree: src.tree, children: nodes(src, n.items, ids) });
      } else if ("repo" in n && typeof n.repo === "string") {
        if (src.tree !== WORKSPACE_TREE) diags.warn("docs-tree-repo", `${src.rel}: only the workspace tree places repos ('${n.repo}' ignored)`);
        else if (!loaded.repos.some((x) => x.id === n.repo)) diags.warn("docs-tree-repo", `${src.rel}: no repo '${n.repo}' in the workspace file`);
        else if (shownRepos.has(n.repo)) diags.warn("docs-tree-duplicate", `${src.rel}: repo '${n.repo}' is placed twice; the first place is kept`);
        else { shownRepos.add(n.repo); out.push(repoGroup(n.repo)); }
      }
    }
    return out;
  };
  const repoGroup = (id: string): DocsGroup => {
    const src = sources.find((s) => s.tree === id)!;
    const f = files.get(id);
    return { kind: "group", id: "", title: repoTitle(id), tree: id, children: nodes(src, f?.items, groupIds(Array.isArray(f?.items) ? f!.items : [])) };
  };

  const ws = files.get(WORKSPACE_TREE);
  const wsItems = Array.isArray(ws?.items) ? ws!.items : [];
  const top = nodes(sources[0]!, wsItems, groupIds(wsItems));
  // repo trees are built where the workspace places them; the rest follow in repo order
  for (const repo of loaded.repos) if (!shownRepos.has(repo.id)) { shownRepos.add(repo.id); top.push(repoGroup(repo.id)); }

  // Unsorted: every module doc and `docs` artifact no tree placed, module by module (path order)
  const unsorted: DocsNode[] = [];
  const seen = new Set<string>();
  for (const m of Object.values(modules).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const base = m.path ? `${m.path}/` : "";
    const candidates = [...(m.readmeFile ? [base + m.readmeFile] : []), ...m.artifacts.filter((a) => a.role === "docs" && a.path.endsWith(".md")).map((a) => base + a.path)];
    for (const rel of candidates) {
      if (placed.has(rel) || seen.has(rel)) continue;
      seen.add(rel);
      const l = leaf(rel, null);
      if (l) unsorted.push(l);
    }
  }
  top.push({ kind: "group", id: "unsorted", title: "Unsorted", tree: null, children: unsorted });
  return top;
}
