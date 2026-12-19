#!/usr/bin/env node
// DOC-7: move inline block text (`detail:`) out of authored facets into markdown.
// For each authored facet with detail text, appends a section per block to facets/<facet>.md
//   <a id="<node>"></a>
//   ## <label>
//   <detail>
// then sets `doc: facets/<facet>.md#<node>` on the node and removes `detail`. Comments and layout of the
// YAML are kept. Usage: node scripts/move-detail-to-md.mjs <workspace-root> [--dry-run]
import fs from "node:fs";
import path from "node:path";
const YAML = (await import("yaml")).default;
const { buildWorkspace } = await import("../src/core/model.ts");

const root = path.resolve(process.argv[2] ?? ".");
const dry = process.argv.includes("--dry-run");
const built = buildWorkspace(root);
let facets = 0, moved = 0;
for (const m of built.modules.values()) {
  for (const f of m.facets) {
    const src = fs.readFileSync(f.file, "utf8");
    const doc = YAML.parseDocument(src);
    const nodes = doc.get("nodes");
    if (!nodes || !nodes.items) continue;
    const mdRel = `facets/${f.data.id}.md`;
    const mdFile = path.join(m.dir, mdRel);
    const sections = [];
    nodes.items.forEach((item, i) => {
      const detail = item.get?.("detail");
      if (typeof detail !== "string" || !detail.trim() || item.get("doc")) return;
      const id = String(item.get("id")); const label = String(item.get("label") ?? id);
      sections.push(`<a id="${id}"></a>\n## ${label}\n\n${detail.trim()}\n`);
      doc.setIn(["nodes", i, "doc"], `${mdRel}#${id}`);
      doc.deleteIn(["nodes", i, "detail"]);
      moved++;
    });
    if (!sections.length) continue;
    facets++;
    const head = fs.existsSync(mdFile) ? fs.readFileSync(mdFile, "utf8").trimEnd() + "\n\n"
      : `# ${f.data.title ?? f.data.id}\n\n${f.data.summary ? f.data.summary.trim() + "\n\n" : ""}`;
    if (dry) { console.log(`would write ${path.relative(root, mdFile)} (${sections.length} blocks)`); continue; }
    fs.writeFileSync(mdFile, head + sections.join("\n"));
    fs.writeFileSync(f.file, doc.toString({ lineWidth: 0 }));
    console.log(`${path.relative(root, f.file)} -> ${path.relative(root, mdFile)} (${sections.length} blocks)`);
  }
}
console.log(`${dry ? "would move" : "moved"} ${moved} block texts in ${facets} facets`);
