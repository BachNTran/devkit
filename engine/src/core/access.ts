// The narrow read interface the write side uses (design review finding 12): where a module, a work item
// or a repo lives on disk, and the schemas to check a file with. The write layer goes through these
// instead of reaching into the loader's shapes, so the loader can change without touching every writer.
import type { Built } from "./model.ts";
import type { LoadedModule, RepoInfo, WorkParsed } from "./loader.ts";
import { SchemaValidator } from "./schema.ts";
import type { Release, WorkItem } from "./types.ts";

/** What a writer may know about a module's files. */
export type ModuleFiles = Readonly<Pick<LoadedModule, "id" | "dir" | "path" | "manifestFile" | "manifest" | "facets" | "lock" | "traveler" | "marks">>;
/** What a writer may know about a repo. */
export type RepoFiles = Readonly<Pick<RepoInfo, "id" | "dir" | "path" | "module" | "workDir" | "versions">>;
export type WorkFile = Readonly<Pick<WorkParsed<WorkItem | Release>, "file" | "rel" | "dir" | "repo">>;

export const moduleFiles = (built: Built, id: string): ModuleFiles | undefined => built.modules.get(id);
export const schemasOf = (built: Built): SchemaValidator => SchemaValidator.forWorkspace(built.root, built.loaded.file.foundation);
/** The workspace's own work dir (director-level items, the inbox, agent status), if it has one. */
export const workspaceWorkDir = (built: Built): string | null => built.loaded.workDir;
export const reposOf = (built: Built): readonly RepoFiles[] => built.loaded.repos;
export const workItemFile = (built: Built, id: string): WorkFile | undefined => built.loaded.items.find((i) => i.data.id === id);
/** Every work dir: the workspace's, then each repo's (null when a repo has none). */
export const workDirs = (built: Built): (string | null)[] => [built.loaded.workDir, ...built.loaded.repos.map((r) => r.workDir)];
export const releaseFile = (built: Built, id: string): WorkFile | undefined => built.loaded.releases.find((r) => r.data.id === id);
