// Test helpers: every test that writes works on a temp copy of a fixture.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildWorkspace } from "../src/core/model.ts";

export const ENGINE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MINI = path.join(ENGINE_DIR, "test", "fixtures", "mini");

/** Copy a fixture to a fresh temp dir and return its root. */
export function tempCopy(src = MINI): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devkit-test-"));
  fs.cpSync(src, dir, { recursive: true });
  return dir;
}

export const write = (root: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
export const read = (root: string, rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
export const edit = (root: string, rel: string, from: string | RegExp, to: string) => {
  const before = read(root, rel);
  const after = before.replace(from, to);
  if (after === before) throw new Error(`edit of ${rel} changed nothing (${String(from)})`);
  write(root, rel, after);
};

/** Build a mutated copy of the fixture and return its diagnostics. */
export function diagnosticsAfter(mutate: (root: string) => void) {
  const root = tempCopy();
  mutate(root);
  return buildWorkspace(root).model.diagnostics;
}
export const codes = (d: { code: string }[]) => d.map((x) => x.code);

/**
 * A local git repo to import (SPEC §1.3): `<tmp>/<name>` on branch main with a Dev Kit repo module.yaml
 * and a submodule `sub`. Returns its file:// URL. Sets git identity and file-protocol env for this process.
 */
export function makeGitRepo(name = "ext", opts: { module?: boolean } = {}): string {
  Object.assign(process.env, {
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
    GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "protocol.file.allow", GIT_CONFIG_VALUE_0: "always",
  });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "devkit-git-"));
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });
  const sub = path.join(base, "sub");
  fs.mkdirSync(sub);
  git(sub, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(sub, "file.txt"), "from the submodule\n");
  git(sub, "add", "."); git(sub, "commit", "-q", "-m", "sub");
  const dir = path.join(base, name);
  fs.mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  if (opts.module !== false)
    fs.writeFileSync(path.join(dir, "module.yaml"), `devkit: 1\nid: ${name}\ntitle: Imported ${name}\nkind: repo\nlayer: product\nsummary: An imported repo.\n`);
  fs.writeFileSync(path.join(dir, "README.md"), `# ${name}\n`);
  git(dir, "add", ".");
  git(dir, "submodule", "add", "-q", `file://${sub}`, "sub");
  git(dir, "commit", "-q", "-m", "init");
  return `file://${dir}`;
}
