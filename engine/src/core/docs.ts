// Block text comes from markdown (SPEC §3, DOC-7). A node's `doc: "<path>#<anchor>"` points at a section
// of a markdown file in its module; this file reads it. Pure: reads files, writes nothing.
import fs from "node:fs";
import path from "node:path";

/** GitHub-style heading slug: lower case, spaces to dashes, punctuation dropped. */
export function slug(text: string): string {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-");
}

const ANCHOR = /^\s*<a\s+(?:id|name)="([^"]+)"\s*><\/a>\s*$/i;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

/**
 * The section of `markdown` for `anchor`: from `<a id="anchor"></a>` (or a heading whose slug is
 * `anchor`) to the next anchor line or a heading of the same or higher level. The section's own first
 * heading is dropped (the block label is the title). Undefined when the anchor is not there.
 */
export function section(markdown: string, anchor: string): string | undefined {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const at = (i: number): string => lines[i] ?? "";
  let start = -1; let level = 7;
  for (let i = 0; i < lines.length; i++) {
    const a = ANCHOR.exec(at(i));
    if (a && a[1] === anchor) { start = i + 1; break; }
    const h = HEADING.exec(at(i));
    if (h && slug(h[2] ?? "") === anchor) { start = i; break; }
  }
  if (start < 0) return undefined;
  while (start < lines.length && at(start).trim() === "") start++;
  const first = HEADING.exec(at(start));
  if (first) { level = (first[1] ?? "").length; start++; }
  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (ANCHOR.test(at(i))) { end = i; break; }
    const h = HEADING.exec(at(i));
    if (h && (h[1] ?? "").length <= level) { end = i; break; }
  }
  return lines.slice(start, end).join("\n").trim();
}

/** Read `<moduleDir>/<path>` and return the whole file or the anchored section. */
export function readDoc(moduleDir: string, ref: string): { path: string; anchor?: string; markdown?: string; missing?: string } {
  const [p = "", anchor] = ref.split("#", 2);
  const file = path.resolve(moduleDir, p);
  if (!file.startsWith(path.resolve(moduleDir) + path.sep)) return { path: p, anchor, missing: "points outside the module" };
  let text: string;
  try { text = fs.readFileSync(file, "utf8"); } catch { return { path: p, anchor, missing: "file not found" }; }
  if (!anchor) return { path: p, markdown: text.trim() };
  const s = section(text, anchor);
  return s === undefined ? { path: p, anchor, missing: `no section '${anchor}'` } : { path: p, anchor, markdown: s };
}

/**
 * A module's main doc (DOC-12): `<module-name>.md`, the name being the last segment of its id
 * (fw.drv.sht3x -> sht3x.md); repo and workspace roots keep README.md. A module with only a README.md is
 * still read, marked `legacy` (info doc-readme-name).
 */
export function readModuleDoc(moduleDir: string, id: string, root: boolean): { file: string; markdown: string; legacy: boolean } | undefined {
  for (const file of root ? ["README.md"] : [`${id.split(".").at(-1)}.md`, "README.md"]) {
    try { return { file, markdown: fs.readFileSync(path.join(moduleDir, file), "utf8").trim(), legacy: !root && file === "README.md" }; } catch { /* next */ }
  }
  return undefined;
}
