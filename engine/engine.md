# Dev Kit engine

Reads the Dev Kit files that sit beside your code (`module.yaml`, requirements,
test plans, facets, locks, travelers, work items) and turns them into one
model (`model.json`, SPEC §5). Three front doors use it: a CLI for humans and CI,
an HTTP API for the viewer, and an MCP server for LLM agents.

The engine is described in its own format. Each folder below is a Dev Kit module:

| folder | module | role |
|---|---|---|
| `src/core/` | `engine.core` | pure library: files in, `Model` out (never writes) |
| `src/write/` | `engine.write` | the only code that writes into module/work dirs |
| `src/cli/` | `engine.cli` | `facet <command>` |
| `src/server/` | `engine.api` | HTTP API + SSE + static viewer (node:http) |
| `src/mcp/` | `engine.mcp` | MCP tools over stdio |
| `schemas/` | `engine.schemas` | bundled copy of `foundation/schemas` (fallback) |
| `test/` | `engine.fixtures` | the `mini` fixture workspace + test helpers |

Open `facets/pipeline.facet.yaml` for the data flow and
`facets/toolchain.facet.yaml` for every command.

## Quick start

```sh
cd engine
npm install
npm test                                   # vitest
node bin/devkit.mjs validate --root ..      # or run it from anywhere inside a workspace
node bin/devkit.mjs status --root ..
node bin/devkit.mjs serve --root .. --viewer ../viewer/dist
```

Node 22.18 or newer. Node strips the TypeScript types itself, so there is no build step
(`npm run typecheck` checks the types; `npm run build` emits JS to `dist/` if you want it).

One check for everything (types, import boundaries, tests, validation): `tools/check.sh`
from the workspace root. The layering it enforces is in `scripts/check-boundaries.mjs`.

The viewer's browser checks can run on a real export: `node engine/scripts/viewer-fixture.mjs`
writes `engine/test/fixtures/mini.model.json` (the mini test workspace, fixed clock, no data dir);
`--check` (in `check.sh`) fails when it is out of date.

## Commands

The workspace root is `--root <dir>`, or else the nearest ancestor that has a `devkit.workspace.yaml`.

| command | what it does |
|---|---|
| `devkit validate [--json]` | print diagnostics; exit 1 if there is any error |
| `devkit lock <module> \| --all` | (re)write `module.lock.json` |
| `devkit status` | module, layer, status, short hash, status of each env |
| `devkit verify <module> \| --all [--env E] [--force] [--verbose]` | run the non-manual verify envs and write a traveler record. An env that is already verified for the current closure prints `skipped (unchanged)` |
| `devkit verify <module> --attest <env> --by <name> --result pass\|fail [--summary ".."]` | record the result of a manual env, as `agent:<name>` (a `--by` claiming a human is refused) |
| `devkit approve ...` | refused (exit 2): only the owner approves, on the hub with the passcode (WAY-23, SPEC §4.10) |
| `devkit version [<repo>]` | each repo's version and the modules changed since its manifest |
| `devkit version <repo> bump patch\|minor\|major` / `set <x.y.z>` | write the repo's `version:` and its version manifest (SPEC §1.1) |
| `devkit site [<repo> \| --all] [-o <dir>]` | static hub package (index.html + model.json), opens with no server; needs `npm --prefix viewer run build:site` once |
| `devkit import <url> [--id <id>] [--path <dir>] [--branch main]` | clone a repo with its submodules into the workspace and add it (no credentials in the URL) |
| `devkit serve ... --allow-origin <origin>` | let one more browser origin (e.g. a vite dev server) call the API |
| `devkit serve ... --editor-url <url> --editor-token-file <file>` | where the hub's "Open in editor" goes (`tools/editor.sh`, SPEC §5.3) |
| `devkit report <release> [-o <dir>] [--json]` | release report (TST-12) to `<work>/reports/<release>.md` + `.json`; exit 1 while not ready |
| `devkit agent start\|status\|done <id> [--role r] [--item WI-n] [--doing "..."]`, `devkit agent [list]` | live agent status for the hub (SPEC §4.5) |
| `devkit chat [list]`, `devkit chat <agent> [post "<text>"]` | the hub's chat with an agent (SPEC §4.6) |
| `devkit export -o model.json` | write the model |
| `devkit serve [--port 4477] [--viewer <dist>]` | start the HTTP API, plus static files if `--viewer` is given |
| `devkit mcp` | start the MCP server on stdio |

HTTP: `GET /api/model`, `GET /api/modules/:id`, `GET /api/diagnostics`,
`GET /api/work/:id`, `GET /api/events` (SSE `changed`), `GET /api/approver`,
`POST /api/approver/setup|login`, `POST /api/approve`, `POST /api/revoke` (hub origin and passcode token only, SPEC §4.10),
`POST /api/work/:id/thread`, `PUT /api/modules/:id/facets/:facetId`,
`POST /api/feedback`, `POST /api/feedback/resolve` (SPEC §2.5), `PUT /api/drafts`,
`DELETE /api/drafts?module=&facet=` (SPEC §3.2), `POST /api/ask` (point and tell, SPEC §4.4), `POST /api/inbox`, `GET /api/inbox` (the hub's
note to the director, SPEC §4.2; `src/write/inbox.ts`).

MCP tools: `devkit_list_modules`, `devkit_get_module`, `devkit_get_facet`,
`devkit_status`, `devkit_validate`, `devkit_upsert_facet`, `devkit_verify`,
`devkit_approve` (always refuses: agents never approve),
`devkit_work_list`, `devkit_work_get`, `devkit_work_post`, `devkit_work_report` (progress with files), `devkit_work_open_questions`,
`devkit_feedback_list`, `devkit_feedback_resolve`, `devkit_drafts_list`, `devkit_draft_get`,
`devkit_draft_discard`, `devkit_inbox_list`, `devkit_inbox_file` (director only).

Block text comes from markdown: a node's `doc:` section (`src/core/docs.ts`). To move old inline
`detail:` text into markdown: `node scripts/move-detail-to-md.mjs <workspace-root>` (DOC-7).

## Test results for verify envs

A verify env's `run` command prints one line per test case, `DEVKIT-TC <ID> PASS|FAIL`.
The engine's own envs use `scripts/devkit-tc.mjs`. It runs vitest and maps each test
whose name starts with a TC id (for example `it("ENG-TC-003 ...")`) to such a line.

## File formats

[`../SPEC.md`](../SPEC.md) is the contract. Its types are in [`../contract/`](../contract/contract.md):
the model (`model.ts`, SPEC §5) and the file formats with their fixed sets, generated from the schemas
(`files.generated.ts`); `src/core/types.ts` re-exports them (WI-0038). The JSON Schemas are in
`foundation/schemas/`, and `npm run sync-schemas` refreshes the bundled copy.
Engine-specific choices are listed in `NOTES.md`.
