// The module panel beside the code: one facet as a small SVG diagram, the module's doc under it, and per block
// its text with "Go to source". A light renderer of the model, not the hub embedded: a block click has to reach
// the editor (open the source), which an embedded hub page cannot do without changing the viewer.
// Pure: returns HTML; every model string is escaped, and the CSP allows only this page's own nonce'd style and script.
import type { FacetView, ModuleView, NodeView } from "../../contract/index.ts";
import { originMark, statusLine } from "./tree.ts";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '<span class="link">$1</span>'); // links show their text only: no navigation out of the webview
}

/** A small markdown subset (headings, lists, fenced code, tables as text, paragraphs). Escapes everything first. */
export function markdown(md: string): string {
  const out: string[] = [];
  let para: string[] = [];
  let list: string[] = [];
  let pre: string[] | null = null;
  let table: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(" "))}</p>`);
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`);
    if (table.length) out.push(`<pre>${esc(table.join("\n"))}</pre>`);
    para = []; list = []; table = [];
  };
  for (const line of md.replace(/\r\n?/g, "\n").split("\n")) {
    if (pre) {
      if (/^\s*```/.test(line)) { out.push(`<pre><code>${esc(pre.join("\n"))}</code></pre>`); pre = null; } else pre.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) { flush(); pre = []; continue; }
    if (/^\s*<a id="[^"]*"><\/a>\s*$/.test(line)) continue; // DOC anchors: invisible in the hub too
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const li = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (h) { flush(); const n = Math.min(h[1]!.length + 1, 6); out.push(`<h${n}>${inline(h[2]!)}</h${n}>`); }
    else if (/^\s*\|/.test(line)) { if (para.length || list.length) flush(); table.push(line); }
    else if (li) { if (para.length || table.length) flush(); list.push(li[1]!); }
    else if (!line.trim()) flush();
    else if (list.length && /^\s+/.test(line)) list[list.length - 1] += " " + line.trim();
    else { if (list.length || table.length) flush(); para.push(line.trim()); }
  }
  if (pre) out.push(`<pre><code>${esc(pre.join("\n"))}</code></pre>`);
  flush();
  return out.join("\n");
}

export const BOX = { w: 168, h: 46, gx: 64, gy: 22 };
/** Node positions: the facet's saved layout when it places every block, else columns by longest path from the sources. */
export function layout(f: FacetView): Map<string, { x: number; y: number }> {
  const nodes = f.nodes.filter((n) => n.kind !== "group"); // shortcut: groups are not drawn as frames; draw them when a facet needs it
  const pos = new Map<string, { x: number; y: number }>();
  if (f.layout && nodes.every((n) => f.layout![n.id])) {
    const xs = nodes.map((n) => f.layout![n.id]!.x), ys = nodes.map((n) => f.layout![n.id]!.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    for (const n of nodes) pos.set(n.id, { x: f.layout[n.id]!.x - x0, y: f.layout[n.id]!.y - y0 });
    return pos;
  }
  const rank = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) { // at most n passes: a cycle stops growing here
    let moved = false;
    for (const e of f.edges) {
      const a = rank.get(e.from), b = rank.get(e.to);
      if (a !== undefined && b !== undefined && b < a + 1 && a + 1 < nodes.length) { rank.set(e.to, a + 1); moved = true; }
    }
    if (!moved) break;
  }
  const row = new Map<number, number>();
  for (const n of nodes) {
    const r = rank.get(n.id)!, i = row.get(r) ?? 0;
    row.set(r, i + 1);
    const along = r * (f.direction === "DOWN" ? BOX.h + BOX.gy * 2 : BOX.w + BOX.gx);
    const across = i * (f.direction === "DOWN" ? BOX.w + BOX.gx / 2 : BOX.h + BOX.gy);
    pos.set(n.id, f.direction === "DOWN" ? { x: across, y: along } : { x: along, y: across });
  }
  return pos;
}

const clickable = (n: NodeView) => !!(n.doc || n.detail || n.source?.length || n.module);
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function diagram(f: FacetView): string {
  const pos = layout(f);
  const nodes = f.nodes.filter((n) => pos.has(n.id));
  const pad = 8;
  const w = Math.max(...[...pos.values()].map((p) => p.x), 0) + BOX.w + pad * 2;
  const h = Math.max(...[...pos.values()].map((p) => p.y), 0) + BOX.h + pad * 2;
  const mid = (id: string) => { const p = pos.get(id)!; return { x: p.x + pad + BOX.w / 2, y: p.y + pad + BOX.h / 2 }; };
  const edges = f.edges.filter((e) => pos.has(e.from) && pos.has(e.to)).map((e) => {
    const a = mid(e.from), b = mid(e.to);
    const label = e.label ? `<text class="elabel" x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 - 4}">${esc(cut(e.label, 24))}</text>` : "";
    return `<line class="edge" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" marker-end="url(#arrow)"/>${label}`;
  });
  const boxes = nodes.map((n, i) => {
    const p = pos.get(n.id)!;
    const act = clickable(n);
    const attrs = act ? ` class="node click" tabindex="0" role="button" data-node="${i}" aria-label="${esc(n.label)}"` : ` class="node" data-node="${i}"`;
    return `<g${attrs}><rect x="${p.x + pad}" y="${p.y + pad}" width="${BOX.w}" height="${BOX.h}" rx="6"/>` +
      `<text x="${p.x + pad + 10}" y="${p.y + pad + 19}">${esc(cut(n.label, 24))}</text>` +
      `<text class="kind" x="${p.x + pad + 10}" y="${p.y + pad + 36}">${esc(n.kind)}${n.review === "changed" || n.review === "new" ? ` · ${n.review}` : ""}</text></g>`;
  });
  return `<svg class="diagram" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(f.title)}">` +
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arrowhead"/></marker></defs>` +
    edges.join("") + boxes.join("") + `</svg>`;
}

function details(f: FacetView): string {
  return f.nodes.filter((n) => n.kind !== "group").map((n, i) => {
    const text = n.doc?.markdown ?? n.detail ?? "";
    const src = (n.source ?? []).map((r) => `<button data-cmd="source" data-arg="${esc(r)}">Go to source: ${esc(r)}</button>`).join("");
    const drill = n.module ? `<button data-cmd="drill" data-arg="${esc(n.module)}">Open module ${esc(n.module)}</button>` : "";
    return `<section class="detail" id="d-${i}" hidden><h3>${esc(n.label)} <span class="dim">${esc(n.kind)}</span></h3>${text ? markdown(text) : '<p class="dim">No text for this block.</p>'}<div class="row">${src}${drill}</div></section>`;
  }).join("\n");
}

/** The whole panel page. `nonce` gates the one style and script; `cspSource` is the webview's own resource origin. */
export function panelHtml(m: ModuleView, facetId: string | undefined, nonce: string, cspSource: string): string {
  const f = m.facets.find((x) => x.id === facetId) ?? m.facets.find((x) => x.id === m.defaultFacet) ?? m.facets[0];
  const tabs = m.facets.map((x) => `<button class="tab${x.id === f?.id ? " on" : ""}" data-cmd="facet" data-arg="${esc(x.id)}">${esc(x.title || x.id)}</button>`).join("");
  const mark = originMark(m);
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource}; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
body{font:13px var(--vscode-font-family);color:var(--vscode-foreground);padding:8px 14px}
button{font:inherit;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-contrastBorder,transparent);border-radius:4px;padding:3px 9px;margin:2px 4px 2px 0;cursor:pointer}
button:hover,button:focus-visible{background:var(--vscode-button-secondaryHoverBackground);outline:1px solid var(--vscode-focusBorder)}
.primary{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
.tab.on{border-color:var(--vscode-focusBorder)}
.mark{font-size:11px;padding:1px 6px;border-radius:8px;margin-left:6px}
.mark.devkit{background:var(--vscode-charts-purple);color:#fff}.mark.content{background:var(--vscode-charts-green);color:#000}.mark.workspace{background:var(--vscode-badge-background);color:var(--vscode-badge-foreground)}
.dim{opacity:.7;font-weight:normal;font-size:12px}
.diagram{display:block;margin:8px 0;max-width:100%;height:auto}
.node rect{fill:var(--vscode-editor-background);stroke:var(--vscode-panel-border);stroke-width:1}
.node.click rect{fill:var(--vscode-editorWidget-background);stroke:var(--vscode-focusBorder);stroke-width:1.5}
.node.click{cursor:pointer}.node.click:hover rect,.node.click:focus rect{stroke-width:2.5}.node.click:focus{outline:none}
.node text{fill:var(--vscode-foreground);font-size:12px}.node text.kind{opacity:.65;font-size:10px}
.edge{stroke:var(--vscode-foreground);opacity:.45}.arrowhead{fill:var(--vscode-foreground);opacity:.6}.elabel{fill:var(--vscode-foreground);opacity:.7;font-size:10px;text-anchor:middle}
.detail{border-left:3px solid var(--vscode-focusBorder);padding:2px 10px;margin:8px 0}
pre{background:var(--vscode-textCodeBlock-background);padding:6px;overflow:auto}
.doc{border-top:1px solid var(--vscode-panel-border);margin-top:12px}
</style></head><body>
<h2>${esc(m.title)} <span class="dim">${esc(m.id)}</span><span class="mark ${esc(m.origin)}">${esc(mark)}</span></h2>
<p class="dim">${esc(statusLine(m))}</p>
<div class="row"><button class="primary" data-cmd="hub">Open in hub</button>${m.approved ? "" : `<button data-cmd="approve" title="Opens the hub; approving needs the passcode there (WAY-23)">Approve on the hub…</button>`}</div>
<div class="row">${tabs}</div>
${f ? `<p class="dim">${esc(f.summary ?? "")}</p>${diagram(f)}<p class="dim">Click a raised block for its text and source.</p>${details(f)}` : '<p class="dim">This module has no facets.</p>'}
<div class="doc">${m.readme ? markdown(m.readme) : '<p class="dim">This module has no doc.</p>'}</div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const show = (i) => { for (const s of document.querySelectorAll('.detail')) s.hidden = s.id !== 'd-' + i; document.getElementById('d-' + i)?.scrollIntoView({block: 'nearest'}); };
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-cmd]'); if (c) return vscode.postMessage({ cmd: c.dataset.cmd, arg: c.dataset.arg });
  const n = e.target.closest('.node.click'); if (n) show(n.dataset.node);
});
document.addEventListener('keydown', (e) => { const n = e.target.closest && e.target.closest('.node.click'); if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(n.dataset.node); } });
</script></body></html>`;
}
