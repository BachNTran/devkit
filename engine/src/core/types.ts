// Dev Kit engine types.
// Section 1 re-exports the contract (contract: SPEC §5 model, generated file formats; WI-0038).
// Section 2 holds the raw on-disk shapes (SPEC §1–§4) as the loader sees them.

// ---------- 1. SPEC §5 — engine output ----------

export type {
  Model, ModuleView, FacetView, NodeView, EdgeView, RepoView, DevkitView, Diagnostic, EntryView, SinceApproval, SettingView,
  ModuleStatus, EnvStatus, TestResult, WorkItem, Release, FeedbackItem, FacetDraft, NodeStyle, Place, ThreadEntry,
  ItemSource, SourceItem, DocsNode, DocsGroup, DocsLeaf, DocsTreeFile, DocsTreeNode,
} from "../../../contract/model.ts";
export type { FeedbackFile, DraftNodeOp, DraftEdgeOp, SketchMark, VersionManifestFile } from "../../../contract/files.generated.ts";
import type { FacetDraft, NodeStyle, SinceApproval } from "../../../contract/model.ts";
import type { VersionManifestFile } from "../../../contract/files.generated.ts";
/** `<repo work>/versions/<version>.json` (SPEC §1.1), as generated from version.schema.json. */
export type VersionManifest = VersionManifestFile;

// ---------- 2. On-disk shapes (SPEC §1–§4): generated from the schemas (contract, WI-0038) ----------
// Never declared here by hand: a format changes in its schema, then `node contract/gen.mjs`.

import type * as F from "../../../contract/files.generated.ts";
export type WorkspaceFile = F.WorkspaceFile;
export type ModuleManifest = F.ModuleManifest;
export type InterfaceDecl = NonNullable<ModuleManifest["provides"]>[number];
export type VerifyEnv = NonNullable<ModuleManifest["verify"]>[number];
/** Env identity (SPEC §2.4, MOD-8): name -> a literal, or the sha256 of a file. */
export type IdentitySpec = NonNullable<VerifyEnv["identity"]>;
/** An entry point as declared (SPEC §2, MOD-12). */
export type EntryDecl = NonNullable<ModuleManifest["entries"]>[number];
export type Requirement = F.RequirementsFile["requirements"][number];
export type TestCase = F.TestplanFile["tests"][number];
export type FacetFile = F.FacetFile;
export type FacetNode = F.FacetNode;
export type FacetEdge = F.FacetEdge;
export type LayoutFile = F.LayoutFile;
export type LockFile = F.LockFile;
export type TravelerFile = F.TravelerFile;
export type TravelerRecord = NonNullable<TravelerFile["records"]>[number];
/** `files` (module scope only): path -> sha256 of every artifact at approval time, so later changes can be listed. */
export type Approval = NonNullable<TravelerFile["approvals"]>[number];

