# Install, test and run the engine

From a clean checkout to a served model. Every node's detail is the exact command.

<a id="prereq"></a>
## Node 22 + npm

`node --version` must print v22.18 or newer. No compiler needed: Node strips the TypeScript types itself (the source keeps to erasable syntax: `erasableSyntaxOnly`, `verbatimModuleSyntax`).

<a id="install"></a>
## Install

`cd engine && npm install`

<a id="test"></a>
## Unit tests

`npm test` (vitest; tests sit inside each module under `src/*/test/`)

<a id="types"></a>
## Type check

`npm run typecheck`

<a id="validate"></a>
## Validate workspace

`node bin/devkit.mjs validate --root ..` - exit 1 on any error diagnostic.

<a id="status"></a>
## Status table

`node bin/devkit.mjs status --root ..`

<a id="verify"></a>
## Verify changed modules

`node bin/devkit.mjs verify --all --root ..` - unchanged envs print `skipped (unchanged)`; add `--force` to rerun.

<a id="attest"></a>
## Attest manual env

`node bin/devkit.mjs verify <module> --attest <env> --by human:<you> --result pass --summary "..."`

<a id="lock"></a>
## Refresh locks

`node bin/devkit.mjs lock --all --root ..`

<a id="approve"></a>
## Approve blocks

`node bin/devkit.mjs approve <module> [--node <facet>#<node> | --all-nodes] --by human:<you>`

<a id="export"></a>
## Export model

`node bin/devkit.mjs export -o model.json --root ..`

<a id="serve"></a>
## Serve API + viewer

`node bin/devkit.mjs serve --port 4477 --viewer ../viewer/dist --root ..` then open http://127.0.0.1:4477

<a id="mcp"></a>
## MCP for agents

`node bin/devkit.mjs mcp --root ..` (stdio). Register it in your MCP client as command `node`, args `[engine/bin/devkit.mjs, mcp, --root, <workspace>]`.
