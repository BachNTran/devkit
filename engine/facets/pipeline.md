# How the engine turns files into a model

Files are read, checked, hashed and joined with verification records into one model; the write path goes back to files.

<a id="files"></a>
## Workspace files

`devkit.workspace.yaml`, every `module.yaml`, `requirements.yaml`, `testplan.yaml`, `facets/*.facet.yaml`, `module.lock.json`, `traveler.json`, `work/`. Plain files beside the code - the only source of truth.

<a id="loader"></a>
## Load and discover

Find the workspace file, walk each repo for `module.yaml` (parent = nearest ancestor module; nested workspaces are opaque), parse YAML/JSON.

<a id="schemas"></a>
## Bundled schemas

Fallback copy of `foundation/schemas/`. The workspace's own schemas win when present.

<a id="schema"></a>
## Validate formats

ajv (draft 2020-12) per file kind. Problems become `schema` diagnostics; loading continues.

<a id="hash"></a>
## Hash and close

Expand artifact globs (with exclusions), sha256 each file, module hash, closure over requires/implements. Compare with `module.lock.json`.

<a id="trust"></a>
## Apply traveler

Latest record per env vs current closure gives verified / stale / failed / unverified; approvals vs hashes give block review state.

<a id="derive"></a>
## Derive facets

overview, interfaces, requirements, tests, anatomy, work - generated unless an authored facet has that id.

<a id="model"></a>
## Model

SPEC §5: modules, facets, work, diagnostics. Deterministically sorted.

<a id="cli"></a>
## CLI

`devkit validate | status | verify | export ...` for humans and CI.

<a id="api"></a>
## HTTP API

JSON + SSE `changed` events for the viewer.

<a id="mcp"></a>
## MCP server

Tools for LLM agents (no approvals).

<a id="export"></a>
## model.json

`devkit export -o model.json` - the only thing the viewer reads.

<a id="write"></a>
## Write side

lock, verify (traveler record), approve, upsert facet, work thread post. Never writes outside module/work dirs.
