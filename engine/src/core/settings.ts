// Rule settings (LAY-13, DOC-13, SPEC §2.7): the dev kit's defaults (<foundation>/settings.yaml) and each
// module's `settings:` overrides, resolved per module (nearest module up the parent chain wins), plus the
// doc-depth check the doc_depth setting drives. Pure: reads nothing, writes nothing.
import path from "node:path";
import type { Diagnostics } from "./diag.ts";
import type { LoadedModule } from "./loader.ts";
import type { NodeView, SettingView } from "./types.ts";
import type { SettingsFile } from "../../../contract/files.generated.ts";

/** The defaults as loaded: the file they came from (absolute) and its data; null when there is none. */
export type Defaults = { file: string; data: SettingsFile } | null;

/** Every module's effective settings; unknown keys and values outside a key's list warn and never override. */
export function resolveSettings(
  root: string, defaults: Defaults, modules: Map<string, LoadedModule>, parent: Map<string, string | null>, diags: Diagnostics,
): Map<string, Record<string, SettingView>> {
  const defs = defaults?.data?.settings && typeof defaults.data.settings === "object" ? defaults.data.settings : {};
  const rel = (f: string) => path.relative(root, f).split(path.sep).join("/");
  // own overrides that are valid, per module
  const own = new Map<string, Record<string, string>>();
  for (const m of modules.values()) {
    const s = m.manifest.settings;
    if (!s || typeof s !== "object") continue;
    const ok: Record<string, string> = {};
    for (const [k, v] of Object.entries(s)) {
      const d = defs[k];
      if (!d) diags.warn("setting-unknown", `settings.${k} is not a dev kit setting (known: ${Object.keys(defs).join(", ") || "none"}) (LAY-13)`, m.id);
      else if (typeof v !== "string" || (d.values && !d.values.includes(v)))
        diags.warn("setting-invalid", `settings.${k}: '${String(v)}' is not one of ${(d.values ?? []).join(", ")} (LAY-13)`, m.id);
      else ok[k] = v;
    }
    own.set(m.id, ok);
  }
  const out = new Map<string, Record<string, SettingView>>();
  for (const m of modules.values()) {
    const view: Record<string, SettingView> = {};
    for (const [k, d] of Object.entries(defs)) {
      let at: string | null = m.id;
      while (at && own.get(at)?.[k] === undefined) at = parent.get(at) ?? null;
      const by = at ? modules.get(at)! : null;
      view[k] = by ? { value: own.get(by.id)![k]!, from: by.id, file: rel(by.manifestFile) } : { value: d.default, from: null, file: rel(defaults!.file) };
    }
    out.set(m.id, view);
  }
  return out;
}

export type Depth = "none" | "line" | "section";
const RANK: Record<Depth, number> = { none: 0, line: 1, section: 2 };

/** How deep a block doc is: no text, one plain paragraph, or more (several paragraphs, a list, table, heading or code). */
export function docDepth(markdown: string | undefined): Depth {
  const t = (markdown ?? "").trim();
  if (!t) return "none";
  return t.split(/\n\s*\n/).length === 1 && !/^\s*([-*+] |\d+\. |\||#|```)/m.test(t) ? "line" : "section";
}

/** The depth a block of `kind` should have under the doc_depth setting `value` (DOC-13). */
export function wantedDepth(value: string, kind: string): Depth {
  if (value === "standard") return kind === "module" || kind === "interface" || kind === "decision" ? "section" : "line";
  return value === "none" || value === "line" ? value : "section";
}

/** DOC-13: one info per facet naming the blocks whose doc is deeper or shallower than the scope's setting. */
export function checkDocDepth(nodes: NodeView[], setting: SettingView | undefined, where: string, module: string, diags: Diagnostics): void {
  if (!setting) return;
  const off = nodes.filter((n) => n.kind !== "group").flatMap((n) => {
    const has = docDepth(n.doc?.markdown ?? n.detail), want = wantedDepth(setting.value, n.kind);
    return has === want ? [] : [`${n.id} ${has} (${RANK[has] < RANK[want] ? "shallower than" : "deeper than"} ${want})`];
  });
  if (off.length)
    diags.info("doc-depth", `${where}: ${off.length} block doc${off.length > 1 ? "s" : ""} off doc depth '${setting.value}' set by ${setting.from ?? "the dev kit"} (DOC-13): ${off.slice(0, 6).join(", ")}${off.length > 6 ? ", …" : ""}`, module);
}
