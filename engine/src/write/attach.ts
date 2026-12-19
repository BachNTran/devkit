// Pasted files: the inbox's images (SPEC §4.2) and chat attachments (SPEC §4.6) share one decoder and one
// set of limits. A paste is base64 or a data: URL; images are png, jpeg, webp or gif (never svg: it can
// carry script); any other file is kept as bytes and only ever served as a download.
import { LIMITS } from "./limits.ts";
import { WriteError } from "./files.ts";

export const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
/** 4 files of 5 MB fit the server's 30 MB body cap once base64 encoded. */
export const PASTE_LIMITS = { count: LIMITS.images, bytes: 5_000_000 };

export interface Pasted { type?: string; data: string; name?: string }
export interface Decoded { type: string; ext: string; bytes: Buffer; image: boolean; name: string }

/** A file name safe to store and to put in a header: no dirs, no quotes or control characters. */
export function cleanName(name: unknown, fallback: string): string {
  const base = (typeof name === "string" ? name : "").split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[^\w.() -]/g, "_").replace(/^[. ]+/, "").trim().slice(0, 200);
  return clean || fallback;
}

/** Decode paste `i` (0-based). `imagesOnly` refuses anything but the four image types (the inbox). */
export function decodePasted(p: Pasted, i: number, opts: { imagesOnly?: boolean; label?: string } = {}): Decoded {
  const label = opts.label ?? "image";
  let type = typeof p?.type === "string" ? p.type : "";
  let b64 = typeof p?.data === "string" ? p.data : "";
  const m = /^data:([^;,]*)(?:;[^,]*)?;base64,(.*)$/s.exec(b64);
  if (m) { type = m[1] ?? ""; b64 = m[2] ?? ""; }
  const imageExt = IMAGE_EXT[type];
  if (!imageExt && opts.imagesOnly) throw new WriteError(`${label} ${i + 1}: type '${type || "?"}' is not png, jpeg, webp or gif`);
  const bytes = Buffer.from(b64, "base64");
  if (!bytes.length) throw new WriteError(`${label} ${i + 1} is empty`);
  if (bytes.length > PASTE_LIMITS.bytes) throw new WriteError(`${label} ${i + 1} is over ${PASTE_LIMITS.bytes / 1e6} MB`);
  const fromName = /\.([A-Za-z0-9]{1,10})$/.exec(typeof p?.name === "string" ? p.name : "")?.[1]?.toLowerCase();
  const ext = imageExt ?? fromName ?? "bin";
  const mime = imageExt ? type : /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : "application/octet-stream";
  return { type: mime, ext, bytes, image: !!imageExt, name: cleanName(p?.name, `${label}-${i + 1}.${ext}`) };
}
