// Arranging the docs tree (SPEC §5.4, DOC-14): create, rename, move and remove groups, place and unplace docs,
// in the workspace's or a repo's docs.tree.yaml. The hub and agents (MCP) edit the same files through here,
// so they share one structure. One operation per call, under the write lock, checked against the schema.
import path from "node:path";
import YAML from "yaml";
import { reposOf, schemasOf } from "../core/access.ts";
import { DOCS_TREE_FILE, groupIds, resolveDocPath, WORKSPACE_TREE } from "../core/doctree.ts";
import type { Built } from "../core/model.ts";
import type { DocsTreeFile, DocsTreeNode } from "../core/types.ts";
import { LIMITS } from "./limits.ts";
import { readYamlFile, safeWrite, withWriteLock, WriteError } from "./files.ts";

/**
 * `tree`: "workspace" or a repo id. `parent`/`group`: a group id of that tree ("" or none = its top level).
 * `doc`: a markdown path relative to the workspace root, inside the tree's dir. `index`: the place in the
 * target list once the moved entry is taken out (default: the end).
 */
export type DocsTreeOp =
  | { op: "create"; tree: string; title: string; parent?: string; index?: number }
  | { op: "rename"; tree: string; group: string; title: string }
  | { op: "move"; tree: string; group?: string; doc?: string; parent?: string; index?: number }
  | { op: "remove"; tree: string; group?: string; doc?: string };

export interface DocsTreeResult { tree: string; file: string; group?: string }

type Group = Extract<DocsTreeNode, { group: string }>;
type List = DocsTreeNode[];

export function editDocsTree(built: Built, input: DocsTreeOp): DocsTreeResult {
  const op = input?.op;
  if (!["create", "rename", "move", "remove"].includes(op)) throw new WriteError("docs tree: op must be create, rename, move or remove");
  const dir = treeDir(built, input.tree);
  const file = path.join(dir, DOCS_TREE_FILE);
  const rel = path.relative(built.root, file).split(path.sep).join("/");
  const title = (t: unknown) => {
    const s = typeof t === "string" ? t.trim() : "";
    if (!s) throw new WriteError("docs tree: a group needs a `title`");
    if (s.length > LIMITS.name) throw new WriteError(`docs tree: title is over ${LIMITS.name} characters`);
    return s;
  };
  return withWriteLock(built.root, () => {
    const data: DocsTreeFile = readYamlFile<DocsTreeFile>(file, rel) ?? { devkit: 1, items: [] };
    if (!Array.isArray(data.items)) data.items = [];
    // pin every group's id, so a rename never changes it (ids are what the hub and agents address)
    for (const [n, id] of groupIds(data.items)) (n as Group).id = id;
    const ids = new Set([...groupIds(data.items).values()]);
    const out: DocsTreeResult = { tree: input.tree, file: rel };

    if (input.op === "create") {
      const t = title(input.title);
      const base = t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "group";
      let id = base;
      for (let i = 2; ids.has(id); i++) id = `${base}-${i}`;
      insert(listOf(data.items, input.parent), { group: t, id, items: [] }, input.index);
      out.group = id;
    } else if (input.op === "rename") {
      const g = find(data.items, input.group);
      if (!g) throw new WriteError(`docs tree ${input.tree}: no group '${input.group}'`);
      g.node.group = title(input.title);
      out.group = g.node.id;
    } else {
      if ((input.group === undefined) === (input.doc === undefined)) throw new WriteError("docs tree: give a `group` or a `doc`, not both");
      let node: DocsTreeNode | undefined;
      if (input.group !== undefined) {
        const g = find(data.items, input.group);
        if (!g) throw new WriteError(`docs tree ${input.tree}: no group '${input.group}'`);
        node = g.node;
        if (input.op === "move" && (input.parent === input.group || (input.parent && find(g.node.items ?? [], input.parent))))
          throw new WriteError("docs tree: a group cannot move into itself");
        // a removed group's entries take its place in its parent, so no doc or group is lost
        g.list.splice(g.list.indexOf(node), 1, ...(input.op === "remove" ? g.node.items ?? [] : []));
        out.group = g.node.id;
      } else {
        const docRel = docPath(built.root, dir, String(input.doc));
        const at = findDoc(data.items, built.root, dir, docRel);
        if (at) { node = at.node; at.list.splice(at.list.indexOf(at.node), 1); }
        else if (input.op === "remove") throw new WriteError(`docs tree ${input.tree}: '${input.doc}' is not placed in it`);
        else node = { doc: path.relative(dir, path.join(built.root, docRel)).split(path.sep).join("/") };
      }
      if (input.op === "move") insert(listOf(data.items, input.parent), node!, input.index);
    }

    const problems = schemasOf(built).check("docstree", data);
    if (problems.length) throw new WriteError(`invalid docs tree: ${problems.join("; ")}`);
    safeWrite(dir, file, YAML.stringify(data, { lineWidth: 0 })); // shortcut: comments in the file are not kept; keep them with YAML.Document edits if owners hand-annotate trees
    return out;
  });
}

/** The dir a tree file lives in: the workspace root, or the repo's dir. */
function treeDir(built: Built, tree: unknown): string {
  if (tree === WORKSPACE_TREE) return built.root;
  const r = reposOf(built).find((x) => x.id === tree);
  if (!r) throw new WriteError(`docs tree: no tree '${String(tree)}' (use "workspace" or a repo id)`);
  return r.dir;
}

/** The workspace-relative path of a doc given to an op; it must be a markdown file inside the tree's dir. */
function docPath(root: string, dir: string, doc: string): string {
  if (doc.length > LIMITS.path || path.isAbsolute(doc)) throw new WriteError(`docs tree: '${doc}' is not a workspace-relative path`);
  const res = resolveDocPath(dir, path.relative(dir, path.resolve(root, doc)));
  if ("problem" in res) throw new WriteError(`docs tree: '${doc}' ${res.problem}`);
  return path.relative(root, res.file).split(path.sep).join("/");
}

function find(list: List, id: string | undefined): { list: List; node: Group } | undefined {
  for (const n of list) {
    if (!("group" in n)) continue;
    if (n.id === id) return { list, node: n };
    const sub = find(n.items ?? [], id);
    if (sub) return sub;
  }
  return undefined;
}

function findDoc(list: List, root: string, dir: string, rel: string): { list: List; node: DocsTreeNode } | undefined {
  for (const n of list) {
    if ("doc" in n && path.relative(root, path.resolve(dir, n.doc)).split(path.sep).join("/") === rel) return { list, node: n };
    if ("group" in n) { const sub = findDoc(n.items ?? [], root, dir, rel); if (sub) return sub; }
  }
  return undefined;
}

/** The list of a parent group ("" or undefined = the top level). */
function listOf(items: List, parent: string | undefined): List {
  if (!parent) return items;
  const g = find(items, parent);
  if (!g) throw new WriteError(`docs tree: no group '${parent}'`);
  return (g.node.items ??= []);
}

function insert(list: List, node: DocsTreeNode, index: number | undefined): void {
  const i = typeof index === "number" && Number.isInteger(index) ? Math.max(0, Math.min(index, list.length)) : list.length;
  list.splice(i, 0, node);
}
