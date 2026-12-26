import { describe, expect, it } from "vitest";
import type { FacetView, Model } from "../../contract/index.ts";
import { BOX, esc, layout, markdown, panelHtml } from "../src/panel.ts";
import { STATUS_ICON, blockAt, hubLink, moduleAt, moduleTree, splitRef, statusLine } from "../src/tree.ts";
import { MODEL } from "./fake-engine.ts";

const flat = (ns: ReturnType<typeof moduleTree>): string[] => ns.flatMap((n) => [n.id, ...flat(n.children)]);

describe("tree model", () => {
  it("VSC-TC-003 lists repo, then its modules nested, each once, in the workspace order", () => {
    const t = moduleTree(MODEL);
    expect(t.map((n) => [n.id, n.kind, n.module])).toEqual([["repo:plat", "repo", "plat"], ["repo:prod", "repo", "prod"]]);
    expect(t[0].children.map((n) => n.id)).toEqual(["plat.drv", "plat.hal", "plat.port"]);
    expect(t[1].children[0].id).toBe("prod.app");
    const ids = flat(t);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("VSC-TC-003 marks dev kit and content in words and has an icon for every status", () => {
    const m: Model = structuredClone(MODEL);
    m.modules["plat.hal"].origin = "devkit";
    m.modules["plat.hal"].approved = true;
    const kids = moduleTree(m)[0].children;
    expect(kids.find((n) => n.id === "plat.hal")!.description).toBe("dev kit · approved");
    expect(kids.find((n) => n.id === "plat.drv")!.description).toBe("content");
    for (const s of ["none", "verified", "stale", "failed", "partial", "unverified"] as const) expect(STATUS_ICON[s].icon).toBeTruthy();
  });

  it("VSC-TC-004 finds the module of a file, the block of a line and the hub page", () => {
    expect(moduleAt(MODEL, "plat/drv/src/drv.c")).toMatchObject({ module: { id: "plat.drv" }, rel: "src/drv.c" });
    expect(moduleAt(MODEL, "plat/drvx/a.c")!.module.id).toBe("plat");
    expect(moduleAt(MODEL, "devkit.workspace.yaml")!.module.id).toBe("workspace");
    const drv = MODEL.modules["plat.drv"];
    expect(blockAt(drv, "src/drv.c", 10)).toEqual({ facet: "runtime", block: "cmd" });
    expect(blockAt(drv, "src/other.c", 1)).toBeNull();
    expect(splitRef("src/x.c:42")).toEqual({ path: "src/x.c", line: 42 });
    expect(splitRef("src/x.c#L7")).toEqual({ path: "src/x.c", line: 7 });
    expect(splitRef("src/x.c")).toEqual({ path: "src/x.c" });
    expect(hubLink("http://h:4477", "fw.drv.sht3x", "runtime")).toBe("http://h:4477/#fw-drv-sht3x--runtime");
    expect(statusLine(drv)).toMatch(/^plat\.drv: unverified · \d+\/3 tests$/);
  });
});

describe("panel", () => {
  it("VSC-TC-005 draws every facet of every module without overlapping blocks", () => {
    for (const m of Object.values(MODEL.modules)) for (const f of m.facets) {
      const html = panelHtml(m, f.id, "n0nce", "vscode-resource:");
      expect(html).toContain('<svg class="diagram"');
      const p = [...layout(f).values()];
      for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++)
        expect(Math.abs(p[i].x - p[j].x) >= BOX.w || Math.abs(p[i].y - p[j].y) >= BOX.h, `${m.id}#${f.id}`).toBe(true);
    }
  });

  it("VSC-TC-005 escapes model text and runs only its own nonce'd script", () => {
    const m = structuredClone(MODEL.modules["plat.drv"]);
    m.title = "<img src=x onerror=alert(1)>";
    m.readme = "# Doc\n<script>alert(1)</script>\n\n- `a<b`\n\n```\n</pre><script>\n```";
    const f = m.facets[0] as FacetView;
    f.nodes[0].label = '"><script>x</script>';
    f.nodes[0].source = ['a.c" onclick="x'];
    const html = panelHtml(m, f.id, "n0nce", "vscode-resource:");
    expect(html.match(/<script/g)!.length).toBe(1);
    expect(html).toContain('<script nonce="n0nce">');
    expect(html).not.toContain("<img");
    expect(html).not.toMatch(/data-arg="a\.c" onclick/);
    expect(html).toContain("default-src 'none'");
    expect(markdown("## T\n<a id=\"x\"></a>\ntext **b** [l](http://e)")).toBe('<h3>T</h3>\n<p>text <b>b</b> <span class="link">l</span></p>');
    expect(esc(`<&>"'`)).toBe("&#60;&#38;&#62;&#34;&#39;");
  });

  it("VSC-TC-005 ranks blocks by their edges and survives a cycle", () => {
    const f = { id: "x", viewpoint: "x", title: "x", derived: false, direction: "RIGHT", edges: [
      { id: "1", from: "a", to: "b", kind: "flow" }, { id: "2", from: "b", to: "c", kind: "flow" }, { id: "3", from: "c", to: "a", kind: "flow" }],
      nodes: ["a", "b", "c"].map((id) => ({ id, kind: "step", label: id, hash: "", review: "n/a" })) } as FacetView;
    const p = layout(f);
    expect(p.size).toBe(3);
    expect(p.get("b")!.x).toBeGreaterThan(p.get("a")!.x);
  });
});
