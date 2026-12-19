// The review store and the side files beside modules: where approvals, feedback and drafts live.
import fs from "node:fs";
import path from "node:path";
import type { Approval } from "./types.ts";

/**
 * Where Dev Kit keeps what must not clutter the repos: review marks and the copies of approved files.
 * `$DEVKIT_DATA` if set (a folder outside the code), else `<root>/.devkit` (ignored by git).
 */
export const dataDir = (root: string): string => process.env.DEVKIT_DATA?.trim() || path.join(root, ".devkit");
export const reviewsFile = (root: string): string => path.join(dataDir(root), "reviews.json");
// keyed on inode + size + mtime: every write replaces the file (atomic rename), so two writes in one
// millisecond still give a new inode and are never served stale (design review finding 11)
const reviewsCache = new Map<string, { key: string; data: Record<string, Approval[]> }>();
export function readReviews(root: string): Record<string, Approval[]> {
  const file = reviewsFile(root);
  try {
    const st = fs.statSync(file);
    const mtime = `${st.ino}:${st.size}:${st.mtimeMs}`;
    const hit = reviewsCache.get(file);
    if (hit && hit.key === mtime) return hit.data;
    const data = (JSON.parse(fs.readFileSync(file, "utf8")).modules ?? {}) as Record<string, Approval[]>;
    reviewsCache.set(file, { key: mtime, data });
    return data;
  } catch { return {}; }
}

/** Feedback on a module lives in its own repo, beside its manifest (SPEC §2.5, WAY-9). */
export const feedbackFile = (moduleDir: string): string => path.join(moduleDir, "feedback.yaml");
/** A facet's canvas draft lives beside the facet (SPEC §3.2, DIA-9). */
export const draftFile = (facetsDir: string, facetId: string): string => path.join(facetsDir, `${facetId}.draft.yaml`);
