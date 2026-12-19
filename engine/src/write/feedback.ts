// Feedback (SPEC §2.5, WAY-9): a note on a block or module, written into that module's own repo as
// <module>/feedback.yaml. It is feedback, not a work item and not an order. Agents resolve it with a note.
import { moduleFiles, schemasOf } from "../core/access.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import YAML from "yaml";
import { feedbackFile } from "../core/loader.ts";
import type { Built } from "../core/model.ts";
import type { FeedbackFile, FeedbackItem } from "../core/types.ts";
import path from "node:path";
import { LIMITS } from "./limits.ts";
import { readYamlFile, safeWrite, withWriteLock, WriteError } from "./files.ts";

function load(built: Built, moduleId: string): { dir: string; file: string; data: FeedbackFile } {
  const m = moduleFiles(built, moduleId);
  if (!m) throw new WriteError(`unknown module '${moduleId}'`);
  const file = feedbackFile(m.dir);
  const data = readYamlFile<FeedbackFile>(file, path.relative(built.root, file));
  return { dir: m.dir, file, data: { devkit: 1, module: moduleId, items: Array.isArray(data?.items) ? data!.items : [] } };
}

/** Checked against the feedback schema before it is written (finding 10). */
function save(built: Built, dir: string, file: string, data: FeedbackFile): void {
  const problems = schemasOf(built).check("feedback", data);
  if (problems.length) throw new WriteError(`invalid feedback: ${problems.join("; ")}`);
  safeWrite(dir, file, YAML.stringify(data, { lineWidth: 0 }));
}

export function addFeedback(built: Built, input: { module: string; facet?: string; block?: string; text: string; by?: string; now?: Date }): FeedbackItem {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new WriteError("feedback needs `text`");
  if (text.length > LIMITS.text) throw new WriteError(`feedback text is over ${LIMITS.text} characters`);
  const mod = built.model.modules[input.module];
  if (!mod) throw new WriteError(`unknown module '${input.module}'`);
  if (input.block !== undefined && input.block !== "") {
    const f = mod.facets.find((x) => x.id === input.facet);
    if (!f) throw new WriteError(`module ${input.module} has no facet '${String(input.facet)}'`);
    if (!f.nodes.some((n) => n.id === input.block)) throw new WriteError(`facet ${f.id} has no block '${input.block}'`);
  }
  const now = input.now ?? new Date();
  return withWriteLock(built.root, () => {
  const { dir, file, data } = load(built, input.module);
  let id: string;
  do id = `FB-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex")}`;
  while (data.items!.some((x) => x.id === id));
  const item: FeedbackItem = {
    id, at: now.toISOString(), by: input.by === "agent" ? "agent" : "human",
    ...(input.facet ? { facet: input.facet } : {}), ...(input.block ? { block: input.block } : {}),
    text, status: "open",
  };
  data.items!.push(item);
  save(built, dir, file, data);
  return item;
  });
}

export function resolveFeedback(built: Built, input: { module: string; id: string; resolution: string; by?: string; now?: Date }): FeedbackItem {
  const resolution = typeof input.resolution === "string" ? input.resolution.trim() : "";
  if (!resolution) throw new WriteError("resolving feedback needs a `resolution` saying what was done");
  if (resolution.length > LIMITS.text) throw new WriteError(`resolution is over ${LIMITS.text} characters`);
  return withWriteLock(built.root, () => {
  const { dir, file, data } = load(built, input.module);
  const item = data.items!.find((x) => x.id === input.id);
  if (!item) throw new WriteError(`module ${input.module} has no feedback '${input.id}'`);
  Object.assign(item, { status: "resolved", resolution, resolved_at: (input.now ?? new Date()).toISOString(), resolved_by: input.by === "human" ? "human" : "agent" });
  save(built, dir, file, data);
  return item;
  });
}
