# VS Code extension — notes

Deviations and open issues of `vscode` (DOC-12).

- **The ask's file and line are in the text.** SPEC §4.4's place is module, facet and block; it has no file.
  The extension appends `(at <file>:<lines>)` to the sentence. A `file`/`line` field on the place would need
  a SPEC and engine change (open question for the owner).
- **Browser-only editors need an allowed origin.** In desktop VS Code and openvscode-server the extension runs
  in a Node host and sends no `Origin`. A pure web host (no server) sends the editor's origin, so the hub must
  run with `--allow-origin <editor origin>`; `web.sh` does not pass one today.
- **Not run in a real VS Code window here.** The tests drive the built bundle against a stub of the VS Code
  API and a fake engine, and `openvscode-server --install-extension` accepts the `.vsix`; nothing has drawn
  the views on screen yet.
- **Groups are not drawn as frames** in the panel's diagram; their member blocks are.
- **No `vsce`.** `tools/pack.mjs` writes the `.vsix` itself (to keep the dependency tree small) and checks the
  manifest fields `vsce package` checks; publishing to a marketplace would need `vsce`.
- `tools/tc.mjs` repeats the engine's `scripts/devkit-tc.mjs` for this package, so the module does not run
  another module's script.
