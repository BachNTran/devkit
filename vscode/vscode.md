# Dev Kit in VS Code

A VS Code extension that brings the dev kit into the editor (WI-0078). It works in desktop VS Code and in the
browser editor (openvscode-server, `tools/editor.sh`), and it talks only to the engine's HTTP API
(SPEC §4–5). It reads no workspace file itself except to open one in the editor.

## What it shows

- **Modules** (side bar, Dev Kit icon): each repo, then its modules nested as in the model. The icon is the
  module status (verified, failed, stale, partial, unverified, none); the description says `dev kit` or
  `content` in words (DIA-18) and `approved` when the approval matches. A click opens the module panel.
- **Module panel** (beside the code): the module's facets as tabs, the chosen facet as a small diagram, and the
  module's doc under it. It follows the active file. Raised blocks can be clicked (DIA-16): the block's text
  and one **Go to source** button per `source:` entry (opens the file at its line), or **Open module** for a
  drill target. **Open in hub** opens the same view on the hub.
- **Status bar**: the active file's module, its status and tests passed of planned; **Needs you** with the
  attention count (SPEC §4.7). A click opens the panel or the hub.
- **Agents** (side bar): every agent, its state, item and what it is doing (SPEC §4.5); a click opens its chat.
- **Chat** (side bar): the director's thread or any agent's, read and write (SPEC §4.6). Attachments are
  shown as a count; open them on the hub.

## Commands

| command | what it does | API |
|---|---|---|
| Dev Kit: Ask an agent to work on the selection | one sentence on the selected lines becomes a work item | `POST /api/ask` |
| Dev Kit: Add a note for the director | a note to the inbox, about the file and line when one is open | `POST /api/inbox` |
| Dev Kit: Open module in hub | opens the module's hub page | none |
| Dev Kit: Approve on the hub (passcode there) | opens the module's hub page; the owner approves there | none |
| Dev Kit: Show module diagram and doc | opens the module panel | none |
| Dev Kit: Refresh | reloads the model, attention and agents | `GET /api/model`, `/api/attention`, `/api/agents` |

An ask is placed on the module, and on the block whose `source:` names the file nearest above the line when
there is one; the file and line are added to the sentence (`… (at plat/drv/src/drv.c:12-14)`), because the ask
API's place has no file field.

**Approvals are never made by the extension** (WAY-5, WAY-23). It has no approve or revoke call and sends no
passcode or token; **Approve** opens the hub, which asks for the passcode.

## Setup

Set `devkit.hubUrl` (default `http://127.0.0.1:4477`). In the hub's editor container `127.0.0.1` is the
container itself, so use the hub's private network address there. Updates arrive live over `GET /api/events`; when the
stream drops, the extension reconnects (2 s doubling to 30 s) and reloads.

Origins (SPEC §4.3): desktop VS Code and openvscode-server run the extension in a Node extension host, whose
requests carry no `Origin`, so the hub answers them. A browser-only editor runs the web bundle in the page;
there the hub must be started with `--allow-origin <editor origin>` or its writes are refused.

## Build, test, install

Run through the dev container (the host has no Node):

```sh
tools/dev.sh npm --prefix devkit/vscode ci
tools/dev.sh npm --prefix devkit/vscode run typecheck
tools/dev.sh npm --prefix devkit/vscode test
tools/dev.sh npm --prefix devkit/vscode run package     # -> devkit/vscode/dist/devkit-devkit-<version>.vsix
```

`tools/pack.mjs` bundles `src/extension.ts` twice with esbuild (`dist/node.js` for Node hosts, `dist/web.js` for
the browser, built for the browser platform so a Node import fails the build), checks the manifest the way
`vsce package` does, and writes the `.vsix`. `dist/` is ignored by git. Install it with **Extensions: Install
from VSIX…**, or `code --install-extension <file>`.

Tests (vitest, `test/`) run the API client and the tree model against a fake engine that serves the engine's
own export of its mini test workspace (`engine/test/fixtures/mini.model.json`). The verify env runs
`tools/tc.mjs`, which prints a `DEVKIT-TC` line per case.

## Layout

- `src/api.ts` — the HTTP client and the SSE parser (fetch only).
- `src/tree.ts` — tree, file-to-module, line-to-block, status line, hub links (pure).
- `src/panel.ts` — the module panel's HTML: diagram layout, a small markdown subset, all text escaped.
- `src/chat.ts` — the chat view's page; messages are drawn with `textContent`.
- `src/extension.ts` — the VS Code glue.

## Facets

- `overview` — the parts of the extension and the API routes they use.
