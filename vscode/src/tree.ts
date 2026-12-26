// What the side bar, the status bar and the panel show, worked out from the model (SPEC §5) alone.
// Pure: no vscode import, so it is unit-tested against a real engine export.
import type { FacetView, Model, ModuleView } from "../../contract/index.ts";

export type Status = ModuleView["status"];
export interface TreeNode {
  id: string;                 // "repo:<id>" or the module id
  kind: "repo" | "module";
  label: string;
  description: string;        // the dev kit / content mark (DIA-18), the version, "approved"
  tooltip: string;
  module: string;             // the module it opens (a repo opens its root module; "" when missing)
  status: Status | null;
  children: TreeNode[];
}

/** Codicon and theme colour per module status. */
export const STATUS_ICON: Record<Status, { icon: string; color?: string }> = {
  verified: { icon: "pass", color: "testing.iconPassed" },
  failed: { icon: "error", color: "testing.iconFailed" },
  stale: { icon: "history", color: "list.warningForeground" },
  partial: { icon: "circle-large-outline", color: "list.warningForeground" },
  unverified: { icon: "circle-outline" },
  none: { icon: "circle-small" },
};

/** DIA-18: every module says whether it belongs to the dev kit or to the content, in words. */
export const originMark = (m: ModuleView): string => (m.origin === "devkit" ? "dev kit" : m.origin === "content" ? "content" : "workspace");

function moduleNode(model: Model, id: string, seen: Set<string>): TreeNode | null {
  const m = model.modules[id];
  if (!m || seen.has(id)) return null;
  seen.add(id);
  return {
    id, kind: "module", label: m.title || id,
    description: [originMark(m), m.approved ? "approved" : ""].filter(Boolean).join(" · "),
    tooltip: `${id} — ${m.status}${m.approved ? ", approved" : ""}\n${m.summary}`,
    module: id, status: m.status,
    children: m.children.map((c) => moduleNode(model, c, seen)).filter((n): n is TreeNode => !!n),
  };
}

/** Repo, then its modules nested as in the model (parent/children), in the workspace file's order. */
export function moduleTree(model: Model): TreeNode[] {
  const seen = new Set<string>();
  return model.workspace.repos.map((r) => {
    const root = moduleNode(model, r.module, seen);
    const m = model.modules[r.module];
    return {
      id: `repo:${r.id}`, kind: "repo" as const, label: r.id,
      description: [m ? originMark(m) : "", r.version ? `v${r.version}` : ""].filter(Boolean).join(" · "),
      tooltip: `${r.path}${r.summary ? `\n${r.summary}` : ""}`,
      module: r.module, status: m?.status ?? null,
      children: root?.children ?? [],
    };
  });
}

/** The module a workspace-relative file belongs to: the one with the longest path that contains it. */
export function moduleAt(model: Model, file: string): { module: ModuleView; rel: string } | null {
  let best: ModuleView | null = null;
  for (const m of Object.values(model.modules)) {
    const inside = m.path === "" || file === m.path || file.startsWith(m.path + "/");
    if (inside && (!best || m.path.length > best.path.length)) best = m;
  }
  return best ? { module: best, rel: best.path === "" ? file : file.slice(best.path.length + 1) } : null;
}

/** `src/x.c`, `src/x.c:42` or `src/x.c#L42` -> path and line (the viewer's rule, SPEC §5.2). */
export function splitRef(ref: string): { path: string; line?: number } {
  const m = /^(.*?)(?::(\d+)|#L(\d+))$/.exec(ref);
  return m ? { path: m[1]!, line: Number(m[2] ?? m[3]) } : { path: ref };
}

/** The block whose `source:` names this module-relative file, nearest at or above the line; null when none does. */
export function blockAt(m: ModuleView, rel: string, line: number): { facet: string; block: string } | null {
  let best: { facet: string; block: string; at: number } | null = null;
  for (const f of m.facets) {
    for (const n of f.nodes) {
      for (const ref of n.source ?? []) {
        const r = splitRef(ref);
        const at = r.line ?? 0;
        if (r.path === rel && at <= line && (!best || at > best.at)) best = { facet: f.id, block: n.id, at };
      }
    }
  }
  return best && { facet: best.facet, block: best.block };
}

/** Status bar text for a module: status, tests passed of planned. */
export function statusLine(m: ModuleView): string {
  const pass = m.tests.filter((t) => t.result === "pass").length;
  return `${m.id}: ${m.status}${m.tests.length ? ` · ${pass}/${m.tests.length} tests` : ""}${m.approved ? " · approved" : ""}`;
}

/** The viewer's hash slug (viewer.md, "Routing"): lower case, every char outside [a-z0-9] becomes '-'. */
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "-");
/** The hub page of a module (or one of its facets); a bare module slug opens its default facet. */
export const hubLink = (base: string, module: string, facet?: string) => `${base}/#${slug(module)}${facet ? `--${slug(facet)}` : ""}`;

export const facetOf = (m: ModuleView, id?: string): FacetView | undefined =>
  m.facets.find((f) => f.id === id) ?? m.facets.find((f) => f.id === m.defaultFacet) ?? m.facets[0];
