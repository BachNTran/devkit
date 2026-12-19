// The director's inbox (SPEC §4.2, WI-0029): a note the owner leaves from the hub about anything on
// the page (blocks, modules, facets, items, docs, any element), with pasted images. Each entry is one
// file <workspace work dir>/inbox/<id>.yaml with its images beside it. Never hashed, never a work item:
// the director reads the inbox, files work items where they belong (WAY-14), and marks the entry filed.
import { schemasOf, workspaceWorkDir } from "../core/access.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { Built } from "../core/model.ts";
import type { InboxEntry as InboxEntryFile, InboxTarget as InboxTargetFile } from "../../../contract/files.generated.ts";
import { LIMITS } from "./limits.ts";
import { safeWrite, WriteError, withWriteLock } from "./files.ts";

// the inbox formats are the generated ones (contract, from inbox.schema.json; WI-0038)
export type InboxEntry = InboxEntryFile;
export type InboxTarget = InboxTargetFile;
export type InboxTargetKind = InboxTarget["kind"];
export interface InboxImage { type?: string; data: string } // data: base64 or a data: URL

const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
/** 4 images of 5 MB fit the server's 30 MB inbox body cap once base64 encoded; `open` caps unfiled entries. */
export const INBOX_LIMITS = { images: LIMITS.images, imageBytes: 5_000_000, text: LIMITS.text, targets: LIMITS.targets, open: 200 };

export function inboxDir(built: Built): string {
  return path.join(workspaceWorkDir(built) ?? path.join(built.root, "work"), "inbox");
}

function decode(img: InboxImage, i: number): { ext: string; bytes: Buffer } {
  let type = img.type ?? "";
  let b64 = typeof img.data === "string" ? img.data : "";
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(b64);
  if (m) { type = m[1] ?? ""; b64 = m[2] ?? ""; }
  const ext = IMAGE_EXT[type];
  if (!ext) throw new WriteError(`image ${i + 1}: type '${type || "?"}' is not png, jpeg, webp or gif`);
  const bytes = Buffer.from(b64, "base64");
  if (!bytes.length) throw new WriteError(`image ${i + 1} is empty`);
  if (bytes.length > INBOX_LIMITS.imageBytes) throw new WriteError(`image ${i + 1} is over ${INBOX_LIMITS.imageBytes / 1e6} MB`);
  return { ext, bytes };
}

function cleanTarget(t: unknown): InboxTarget {
  const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
  const kinds: InboxTargetKind[] = ["block", "module", "facet", "item", "doc", "element"];
  const kind = kinds.includes(o.kind as InboxTargetKind) ? (o.kind as InboxTargetKind) : "element";
  const out: InboxTarget = { kind };
  for (const k of ["label", "module", "facet", "block", "item", "path", "selector"] as const)
    if (typeof o[k] === "string" && (o[k] as string).trim()) out[k] = (o[k] as string).trim().slice(0, 500);
  return out;
}

const validate = (built: Built, e: InboxEntry) => {
  const problems = schemasOf(built).check("inbox", e);
  if (problems.length) throw new WriteError(`invalid inbox entry: ${problems.join("; ")}`);
};

/** Write a new entry (and its images). Needs text; targets and images are optional. */
function addInboxUnlocked(built: Built, input: { text?: unknown; url?: unknown; targets?: unknown; images?: unknown; now?: Date }): InboxEntry {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new WriteError("an inbox note needs `text`");
  if (text.length > INBOX_LIMITS.text) throw new WriteError(`text is over ${INBOX_LIMITS.text} characters`);
  const targets = (Array.isArray(input.targets) ? input.targets : []).map(cleanTarget);
  if (targets.length > INBOX_LIMITS.targets) throw new WriteError(`more than ${INBOX_LIMITS.targets} targets`);
  const imgs = Array.isArray(input.images) ? (input.images as InboxImage[]) : [];
  if (imgs.length > INBOX_LIMITS.images) throw new WriteError(`more than ${INBOX_LIMITS.images} images`);
  const decoded = imgs.map(decode);
  if (listInbox(built, "new").length >= INBOX_LIMITS.open)
    throw new WriteError(`the inbox already holds ${INBOX_LIMITS.open} unfiled notes; the director must file some first`);

  const dir = inboxDir(built);
  const now = input.now ?? new Date();
  let id: string;
  do id = `IN-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex")}`;
  while (fs.existsSync(path.join(dir, `${id}.yaml`)));
  const images = decoded.map((d, i) => `${id}-${i + 1}.${d.ext}`);
  const entry: InboxEntry = {
    devkit: 1, id, at: now.toISOString(), by: "human", status: "new", text,
    ...(typeof input.url === "string" && input.url ? { url: input.url.slice(0, 500) } : {}),
    targets, ...(images.length ? { images } : {}),
  };
  validate(built, entry);
  const root = path.dirname(dir);
  // images first, each atomic; the entry last, so an entry never points at a half-written image
  decoded.forEach((d, i) => safeWrite(root, path.join(dir, images[i]!), d.bytes));
  safeWrite(root, path.join(dir, `${id}.yaml`), YAML.stringify(entry, { lineWidth: 0 }));
  return entry;
}

/** Every entry, oldest first; `status` filters (default: all). Unreadable files are skipped. */
export function listInbox(built: Built, status?: "new" | "filed" | "all"): InboxEntry[] {
  const dir = inboxDir(built);
  if (!fs.existsSync(dir)) return [];
  const out: InboxEntry[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^IN-[0-9]{8}-[0-9a-f]{4}\.yaml$/.test(x)).sort()) {
    try {
      const e = YAML.parse(fs.readFileSync(path.join(dir, f), "utf8")) as InboxEntry;
      if (e && typeof e.id === "string" && (!status || status === "all" || e.status === status)) out.push(e);
    } catch { /* broken file: the director sees it with `devkit validate` */ }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/** Mark an entry filed: the director made work items (or decided none were needed, with a note). */
function fileInboxUnlocked(built: Built, input: { id: string; items?: string[]; note?: string; by?: string; now?: Date }): InboxEntry {
  const dir = inboxDir(built);
  const file = path.join(dir, `${input.id}.yaml`);
  if (!/^IN-[0-9]{8}-[0-9a-f]{4}$/.test(input.id) || !fs.existsSync(file)) throw new WriteError(`no inbox entry '${input.id}'`);
  const items = (input.items ?? []).filter((x) => typeof x === "string" && x.trim());
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!items.length && !note) throw new WriteError("filing needs the work `items` made from it, or a `note` saying why none");
  const e = YAML.parse(fs.readFileSync(file, "utf8")) as InboxEntry;
  e.status = "filed";
  e.filed = { at: (input.now ?? new Date()).toISOString(), by: input.by ?? "agent", ...(items.length ? { items } : {}), ...(note ? { note } : {}) };
  validate(built, e);
  safeWrite(path.dirname(dir), file, YAML.stringify(e, { lineWidth: 0 }));
  return e;
}

/** addInbox under the workspace write lock (D-109, WI-0036). */
export function addInbox(built: Built, input: { text?: unknown; url?: unknown; targets?: unknown; images?: unknown; now?: Date }): InboxEntry {
  return withWriteLock(built.root, () => addInboxUnlocked(built, input));
}

/** fileInbox under the workspace write lock (D-109, WI-0036). */
export function fileInbox(built: Built, input: { id: string; items?: string[]; note?: string; by?: string; now?: Date }): InboxEntry {
  return withWriteLock(built.root, () => fileInboxUnlocked(built, input));
}
