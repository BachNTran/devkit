import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = path.join(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));

/** Names in a zip's central directory. */
function zipNames(buf: Buffer): string[] {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const names: string[] = [];
  for (let at = buf.readUInt32LE(end + 16), n = buf.readUInt16LE(end + 10); n > 0; n--) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const len = buf.readUInt16LE(at + 28);
    names.push(buf.subarray(at + 46, at + 46 + len).toString());
    at += 46 + len + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return names;
}

describe("package", () => {
  it("VSC-TC-007 builds a .vsix with both entries and a web bundle free of Node modules", () => {
    execFileSync(process.execPath, [path.join(dir, "tools/pack.mjs")], { cwd: dir, stdio: "pipe" });
    const vsix = path.join(dir, "dist", `${pkg.name}-${pkg.version}.vsix`);
    expect(zipNames(fs.readFileSync(vsix))).toEqual(["[Content_Types].xml", "extension.vsixmanifest", "extension/package.json", "extension/readme.md",
      "extension/media/icon.svg", "extension/dist/node.js", "extension/dist/web.js"]);
    const web = fs.readFileSync(path.join(dir, "dist/web.js"), "utf8");
    expect([...web.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1])).toEqual(["vscode"]);
  });
});

describe("extension glue", () => {
  it("VSC-TC-008 the built bundle activates against a stub VS Code API and the fake engine", async () => {
    const { fakeEngine } = await import("./fake-engine.ts");
    const { stubVscode } = await import("./stub-vscode.ts");
    const { createRequire } = await import("node:module");
    const Module = (await import("node:module")).default as unknown as { _load: (r: string, ...a: unknown[]) => unknown };
    const fake = await fakeEngine();
    const { vscode, rec } = stubVscode({ hubUrl: fake.url, root: "/ws", file: "/ws/plat/drv/src/drv.c", line: 10, input: "Split the read" });
    const load = Module._load;
    Module._load = (r: string, ...a: unknown[]) => (r === "vscode" ? vscode : load(r, ...a));
    const subs: { dispose(): void }[] = [];
    try {
      const ext = createRequire(import.meta.url)(path.join(dir, "dist/node.js"));
      ext.activate({ subscriptions: subs });
      const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); expect(ok()).toBe(true); };
      await until(() => rec.status.some((s) => s.visible && s.text.includes("Needs you 3")));
      expect(rec.status[0].text).toContain("plat.drv: unverified");

      const tree = rec.trees.get("devkit.modules");
      const repos = tree.getChildren();
      expect(repos.map((n: { label: string }) => n.label)).toEqual(["plat", "prod"]);
      for (const n of [...repos, ...repos.flatMap((r: { children: unknown[] }) => r.children)]) expect(tree.getTreeItem(n).iconPath.id).toBeTruthy();
      expect(rec.trees.get("devkit.agents").getChildren()[0].id).toBe("director");

      await rec.commands.get("devkit.showPanel")!("plat.drv");
      expect(rec.panels[0].webview.html).toContain('<svg class="diagram"');
      rec.panels[0].send({ cmd: "source", arg: "src/drv.c:3" });
      rec.panels[0].send({ cmd: "source", arg: "../../etc/passwd" });
      rec.panels[0].send({ cmd: "approve" });
      await until(() => rec.shown.length === 1 && rec.external.length === 1);
      expect(rec.shown[0]).toEqual({ uri: "file:/ws/plat/drv/src/drv.c", line: 3 });
      expect(rec.external[0]).toBe(`${fake.url}/#plat-drv`);

      fake.writes.length = 0;
      await rec.commands.get("devkit.askAgent")!();
      expect(fake.writes).toEqual([{ method: "POST", path: "/api/ask", body: { module: "plat.drv", facet: "runtime", block: "cmd", text: "Split the read (at plat/drv/src/drv.c:10)" } }]);
      await rec.commands.get("devkit.approveOnHub")!();
      expect(fake.writes.some((w) => /approv|revoke/.test(w.path))).toBe(false);
    } finally {
      Module._load = load;
      for (const s of subs) s.dispose();
      await fake.close();
    }
  });
});
