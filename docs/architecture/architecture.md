# Engine architecture

The dev kit's platform is four parts: the **engine** reads plain files into one model, the **viewer**
draws that model, the **contract** fixes the types both share, and the **tools** run them. Every part
is itself a Dev Kit module, so it is described, hashed and reviewed like any other module.

![Dev Kit: how every piece strings together](devkit-architecture.svg)

## Parts

| part | module | what it is | doc |
|---|---|---|---|
| Engine | `engine` | TypeScript package: loads every Dev Kit file in a workspace, validates, hashes and derives status into one model; the only code that writes back | [engine.md](../../engine/engine.md) |
| Viewer | `viewer` | web canvas over the model: drill-down facets, docs, approvals and threads on the hub | [viewer.md](../../viewer/viewer.md) |
| Contract | `contract` | the types the engine and the viewer share: file formats generated from the schemas, the model written once | [contract.md](../../contract/contract.md) |
| Tools | none (repo artifacts) | `dev.sh` (dev container), `check.sh` (every check), `web.sh` (hub over private network), `editor.sh` (editor in the browser) | [README](../../README.md) |
| Specification | none (repo artifact) | the normative file formats and rules | [SPEC.md](../../SPEC.md) |

## Engine layers

The engine is split into modules with a fixed import direction, enforced by
[`check-boundaries.mjs`](../../engine/scripts/check-boundaries.mjs#L1). The read side never writes; one
write layer owns every write; three front doors sit on top.

```mermaid
flowchart LR
  cli["engine.cli<br/>devkit commands"]
  api["engine.api<br/>HTTP API + SSE"]
  mcp["engine.mcp<br/>MCP tools (stdio)"]
  write["engine.write<br/>the only writer"]
  core["engine.core<br/>files in, Model out"]
  contract["contract<br/>shared types"]
  cli --> api
  cli --> mcp
  cli --> write
  api --> write
  mcp --> write
  write --> core
  api --> core
  mcp --> core
  cli --> core
  core -.-> contract
```

| module | folder | role |
|---|---|---|
| `engine.core` | `src/core/` | pure library: discover modules, parse, validate against the schemas, hash, derive facets and status, build the `Model` |
| `engine.write` | `src/write/` | locks, travelers, approvals, feedback, drafts, threads, records; every write goes through one safe store (SPEC §2.6) |
| `engine.api` | `src/server/` | HTTP API for the viewer, SSE change events, static viewer files (SPEC §4.3) |
| `engine.mcp` | `src/mcp/` | the same model and writes as MCP tools for LLM agents |
| `engine.cli` | `src/cli/` | `devkit` commands for people and CI; starts the server and the MCP server |

## Data flow

1. **Files.** A workspace is plain files in git: `devkit.workspace.yaml`, and per module
   `module.yaml`, requirements, test plan, facets, lock and traveler (SPEC §1–§3). Without the
   engine the repo is still a normal repo.
2. **Model.** `engine.core` reads them into one model, `model.json` (SPEC §5). Unchanged files
   give the same hashes, so verification and approvals bound to a hash stay valid
   (see [the trust loop](module-trust-loop.svg)).
3. **Front doors.** The CLI prints or exports the model; the HTTP API serves it to the viewer
   (`GET /api/model`, SSE `changed`); the MCP server gives agents the same reads and writes.
4. **Writes.** Approvals, feedback, drafts, threads and verify results come back through
   `engine.write`, land in files, and the model is rebuilt.
5. **Viewer.** Reads only the model: baked into one static `index.html`, or live from the API.
   `devkit site` builds an offline package with no server (SPEC §5.1).

![Change impact analysis and selective re-verification](change-impact.svg)

## Interfaces

- **HTTP API** (`engine.api`): the endpoint list is in [engine.md](../../engine/engine.md#commands);
  limits and origin rules in SPEC §4.3; approvals with the owner's passcode in SPEC §4.10.
- **MCP** (`engine.mcp`): tools to list and read modules and facets, validate, verify, work items,
  feedback, drafts and the inbox. `devkit_approve` always refuses: agents never approve.
- **CLI** (`engine.cli`): `validate`, `lock`, `status`, `verify`, `version`, `site`, `import`,
  `serve`, `mcp` and more, listed in [engine.md](../../engine/engine.md#commands).
- **Contract**: `model.ts` (the model, SPEC §5) and `files.generated.ts` (one type per file format,
  generated from `foundation/schemas/`).

## Records layer

What the engine writes at run time and is not source (chat threads, live agent status, the
director inbox) is a **record**. Records live on their own branch, `devkit/records`, checked out as
a worktree at `<repo>/.devkit/records/` and ignored on main, so run-time chatter never mixes with
reviewed history. `devkit records init|commit|migrate` manage it (SPEC §1.4, LAY-12).

## Install and hosting

![How the dev kit works, end to end](devkit-flow.svg)

The dev kit is installed once per computer; cores and projects point at its foundation with
`foundation:` in their workspace file. The hub (engine plus viewer) is served over private network only.

## Diagrams

Each diagram is defined once as data in [`gen.py`](gen.py) and written both as an editable
`.drawio` file and an `.svg` export, so geometry and colours match.

| diagram | files | shows |
|---|---|---|
| Dev Kit architecture | `devkit-architecture.drawio` / `.svg` | people and agents, the engine (front doors, read-only core, write layer), the viewer, the workspace of plain files in git |
| Module trust loop | `module-trust-loop.drawio` / `.svg` | one module directory, file, module and closure hash, the verified or stale decision, block review |
| Dev kit flow | `devkit-flow.drawio` / `.svg` | install and hosting, importing repos, the work each repo keeps, the offline package, agents through the hub |
| Change impact analysis | `change-impact.drawio` / `.svg` | which modules a change affects, and re-verifying only those (TST-9, TST-13, TST-14) |
| Three tiers | `../../foundation/layers/tiers.drawio` / `.svg` | dev kit, cores and projects as separate repositories |

Open a `.drawio` file in app.diagrams.net or the draw.io desktop app. To regenerate, edit `gen.py`,
then run `python3 gen.py` and `python3 verify.py` (checks the `.drawio` files and renders
`preview/*.png`).
