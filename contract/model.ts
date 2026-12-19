// The model (SPEC §5): what the engine writes as model.json and the viewer reads. Written once, here;
// the engine and the viewer import it (WI-0038). File formats come from the schemas (files.generated.ts).
import type { FacetDraft, FeedbackItem, NodeStyle, Place, ReleaseFile, ThreadEntry, WorkItemFile } from "./files.generated.ts";
export type { FacetDraft, FeedbackItem, NodeStyle, Place, ThreadEntry };

export interface Model {
  devkit: 1;
  generatedAt: string;
  workspace: { name: string; title: string; summary?: string; root: "workspace"; repos: RepoView[]; devkit: DevkitView };
  modules: Record<string, ModuleView>;
  work: { items: WorkItem[]; releases: Release[] };       // as in §4, plus `repo` (SPEC §4.1)
  diagnostics: Diagnostic[];
  feedback: (FeedbackItem & { module: string })[];         // SPEC §2.5, from each module's feedback.yaml, oldest first
}

/** A work item as in its file (SPEC §4), plus the repo whose work dir holds it (null = the workspace's, §4.1). */
export type WorkItem = WorkItemFile & { repo?: string | null };
/** A release as in its file (SPEC §4), plus its repo. */
export type Release = ReleaseFile & { repo?: string | null };

export interface RepoView {
  id: string; path: string; module: string; summary?: string;
  url?: string;                     // where it was imported from (SPEC §1.3)
  version?: string;                 // MAJOR.MINOR.PATCH from the repo's module.yaml
  versions: string[];               // versions that have a manifest, oldest first
  changed?: string[];               // modules whose hash differs from the current version's manifest (VER-2)
  work: string | null;              // the repo's work dir, relative to the workspace root
}
/** The dev kit in use (SPEC §1.2): the workspace's (where its foundation lives) and the engine's own. */
export interface DevkitView {
  foundation: string;                                   // the foundation dir in use
  installed?: { path: string; repo?: string; version?: string };  // dev kit that holds that foundation
  engine: { path: string; version?: string };           // dev kit this engine runs from
  same: boolean;                                        // installed and engine are the same dir
}

export interface Diagnostic { level: "error" | "warn" | "info"; code: string; message: string; module?: string }

export interface ModuleView {
  id: string; title: string; kind: string; layer: "foundation" | "platform" | "product" | "workspace";
  summary: string; description?: string; language?: string;
  repo: string | null;              // repo id, null for workspace root
  origin: "devkit" | "content" | "workspace"; // DIA-18: inside the dev kit, or the content it organizes (root: workspace)
  path: string;                     // relative to workspace root ("" for root)
  parent: string | null; children: string[];
  provides: { id: string; title?: string; header?: string; summary?: string;
              operations?: { name: string; signature?: string; summary?: string }[] }[];
  requires: { interface: string; as?: string; summary?: string; resolved: boolean }[];
  implements: string[];             // "<moduleId>#<interfaceId>"
  artifacts: { role: string; path: string; sha256: string }[];
  hash: string; closure: string;
  requirements: { id: string; title: string; text?: string; parent?: string }[];
  tests: { id: string; title: string; env: string; kind?: string; file?: string; function?: string;
           verifies?: string[]; setup?: string; checks?: string[];
           result: "pass" | "fail" | "stale" | "not-run" }[];
  verify: { env: string; title?: string; manual?: boolean; run?: string; procedure?: string;
            status: "verified" | "stale" | "failed" | "unverified";
            key: string;                        // verification key now: closure + env identity (MOD-8)
            identity?: Record<string, string>;  // the env identity now, when it has one
            why?: string[];                     // stale: what changed since the record ("closure changed", "toolchain: a -> b")
            record?: { result: string; at: string; by: string; summary?: string; key: string } }[];
  status: "none" | "verified" | "stale" | "failed" | "partial" | "unverified";
  approved: boolean;                // module-scope approval matches current hash
  entries: EntryView[];             // MOD-12: tasks, hooks, apis
  sinceApproval: SinceApproval | null; // files changed since the last module approval; null = never approved (or no file record)
  readme?: string;                  // markdown of the module's README.md
  facets: FacetView[];              // authored first (file-name order), then derived in §3.1 order
  defaultFacet: string;
}

export interface FacetView {
  id: string; viewpoint: string; title: string; summary?: string;
  derived: boolean; direction: "RIGHT" | "DOWN";
  nodes: NodeView[]; edges: EdgeView[];
  layout?: Record<string, { x: number; y: number }>;
  draft?: FacetDraft;               // SPEC §3.2, authored facets only
}

export interface NodeView {
  id: string; kind: string; label: string; detail?: string;
  doc?: { path: string; anchor?: string; markdown: string }; // block text from markdown (SPEC §3); path relative to the workspace root
  module?: string;                  // drill target module id (validated to exist)
  facet?: string;                   // resolved "<moduleId>#<facetId>"
  source?: string[]; group?: string; tags?: string[];
  style?: NodeStyle;                // look hint (SPEC §3, DIA-11), as authored
  hash: string; review: "approved" | "changed" | "new" | "n/a";
  status?: string;                  // module nodes: target module status; test nodes: result
  data?: Record<string, unknown>;   // kind-specific extras
}

export interface EdgeView { id: string; from: string; to: string; kind: string; label?: string }

export type ModuleStatus = ModuleView["status"];
export type EnvStatus = ModuleView["verify"][number]["status"];
export type TestResult = ModuleView["tests"][number]["result"];

/** An entry point in the model: the declared tasks and hooks, then one api per provided interface. */
export interface EntryView {
  kind: "task" | "hook" | "api"; id: string; title: string; summary?: string;
  period?: string; trigger?: string; runs?: string; interface?: string;   // interface: "<module>#<id>" for an api
}
export interface SinceApproval { at: string; by: string; changed: { path: string; change: "added" | "modified" | "removed" }[] }
