# Inside buildModel(root)

The steps from a workspace root to a Model. Problems are collected as diagnostics; nothing throws.

<a id="load"></a>
## Load workspace

Read `devkit.workspace.yaml`, synthesize root module `workspace`, discover modules per repo, parse and schema-check every file.

<a id="ids"></a>
## Unique ids

Drop later duplicates (`duplicate-module-id`), link parents and children.

<a id="ifaces"></a>
## Resolve interfaces

Index `<module>#<interface>` from provides; every requires/implements must resolve (`unresolved-interface`).

<a id="hash"></a>
## Hash artifacts

Expand globs minus exclusions and nested modules; module hash from sorted `<path>\t<sha256>` lines.

<a id="cycle"></a>
## Dependency cycle?

Closure = own hash + dependency closures. A dependency that closes a cycle is reported (`closure-cycle`) and left out.

<a id="locks"></a>
## Compare locks

`lock-missing` (info) or `lock-out-of-date` (warn) against `module.lock.json`.

<a id="trace"></a>
## Check traceability

Global requirement/test ids; unknown parents, envs, verified requirements; requirements nobody verifies.

<a id="work"></a>
## Validate work

Releases, items, scope hashes (SPEC §4).

<a id="trust"></a>
## Apply traveler

Env status, module status, test results, module approval.

<a id="authored"></a>
## Authored facet exists?

For each facet id: an authored facet with that id wins over the derived one.

<a id="resolve"></a>
## Resolve authored nodes

Groups, edges and drill targets checked; node hash + review state; module nodes get target status.

<a id="derive"></a>
## Derive facet

overview / interfaces / requirements / tests / anatomy / work.

<a id="diags"></a>
## Diagnostics

Every step reports here. Sorted: errors first, then module, code, message.

<a id="done"></a>
## Model

Modules sorted by id; authored facets first, derived after.
