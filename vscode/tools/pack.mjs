#!/usr/bin/env node
// Build and package the extension without vsce (WI-0078): bundle src/extension.ts twice with esbuild,
// dist/node.js for the desktop (Node) extension host and dist/web.js for the browser one (platform
// browser, so any Node import fails the build), check the manifest like `vsce package` would, and
// write dist/<name>-<version>.vsix (a zip: [Content_Types].xml, extension.vsixmanifest, extension/...).
//   node tools/pack.mjs        build + package, prints the .vsix path
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(dir, "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));

const fail = (msg) => { console.error(`pack: ${msg}`); process.exit(1); };
for (const k of ["name", "publisher", "version", "main", "browser"]) if (!pkg[k]) fail(`package.json has no ${k}`);
if (!/^\^?\d+\.\d+\.\d+$/.test(pkg.engines?.vscode ?? "")) fail("engines.vscode must be like ^1.90.0");
const v = (s) => s.replace(/^\^/, "").split(".").map(Number);
const [types, engine] = [v(pkg.devDependencies["@types/vscode"]), v(pkg.engines.vscode)];
if (types[0] > engine[0] || (types[0] === engine[0] && types[1] > engine[1])) fail("@types/vscode is newer than engines.vscode (vsce refuses that)");

fs.rmSync(dist, { recursive: true, force: true });
const common = { entryPoints: [path.join(dir, "src/extension.ts")], bundle: true, format: "cjs", external: ["vscode"], target: "es2022", minify: true, logLevel: "error" };
await build({ ...common, platform: "node", outfile: path.join(dir, pkg.main) });
await build({ ...common, platform: "browser", outfile: path.join(dir, pkg.browser) });

const files = [
  ["extension/package.json", JSON.stringify({ ...pkg, devDependencies: undefined, scripts: undefined }, null, 2)],
  ["extension/readme.md", fs.readFileSync(path.join(dir, "vscode.md"))],
  ["extension/media/icon.svg", fs.readFileSync(path.join(dir, "media/icon.svg"))],
  [`extension/${pkg.main.replace(/^\.\//, "")}`, fs.readFileSync(path.join(dir, pkg.main))],
  [`extension/${pkg.browser.replace(/^\.\//, "")}`, fs.readFileSync(path.join(dir, pkg.browser))],
];
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(pkg.name)}" Version="${xml(pkg.version)}" Publisher="${xml(pkg.publisher)}" />
    <DisplayName>${xml(pkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(pkg.description)}</Description>
    <Tags></Tags>
    <Categories>${xml(pkg.categories.join(","))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(pkg.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace,web" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/readme.md" Addressable="true" />
  </Assets>
</PackageManifest>
`;
const types_ = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".md" ContentType="text/markdown"/><Default Extension=".svg" ContentType="image/svg+xml"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>
`;
const out = path.join(dist, `${pkg.name}-${pkg.version}.vsix`);
fs.writeFileSync(out, zip([["[Content_Types].xml", types_], ["extension.vsixmanifest", manifest], ...files]));
console.log(`wrote ${path.relative(process.cwd(), out)} (${fs.statSync(out).size} bytes)`);

/** A plain zip (deflate, no extras): local headers, then the central directory. Fixed time, so the output is reproducible. */
function zip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const packed = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const crc = zlib.crc32(data);
    const head = (sig, size) => { const b = Buffer.alloc(size); b.writeUInt32LE(sig, 0); return b; };
    const lh = head(0x04034b50, 30);
    lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x5821, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(packed.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameBuf.length, 26);
    const ch = head(0x02014b50, 46);
    ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x5821, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(packed.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    local.push(lh, nameBuf, packed);
    central.push(ch, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}
