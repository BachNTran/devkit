# UI regions

The regions of the viewer and the one store they share.

<a id="model"></a>
## model.json

SPEC §5 `Model`. Static build: baked in at build time from `viewer/model.json` (else the fixture). Live build: `GET /api/model`, refetched on SSE `changed`.

<a id="store"></a>
## Zustand store

Current module, facet, selected node, local approvals and replies, UI toggles. Snapshotted for host-driven reloads.

<a id="index"></a>
## Model index

Slug table for `#hash` routing, requirement/test owners, interface providers, drill-target resolution.

<a id="top"></a>
## Top bar

Mark, breadcrumb (collapses on phones), search button, diagnostics popover.

<a id="pills"></a>
## Facet switcher

Authored facets, a divider, then derived facets with an auto glyph.

<a id="hdr"></a>
## Module header

Title, kind/layer chips, status, short hash, and the **N to review** chip that steps through changed/new blocks.

<a id="rail"></a>
## Module tree

Desktop: collapsible left rail. Phone: drawer.

<a id="pal"></a>
## Command palette

Fuzzy search over modules, facets, requirement/test ids and work items. Cmd/Ctrl+K or /.

<a id="canvas"></a>
## Canvas

React Flow + ELK layered layout, one node family per kind, edges styled by kind, review rings.

<a id="insp"></a>
## Inspector

Desktop side panel / phone bottom sheet. Node details by kind, Approve, Open; the module card when nothing is selected.
