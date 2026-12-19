# NOTES — viewer

Ambiguities in SPEC.md and the reading the viewer takes. Nothing here changes the contract.

1. **`node.data` shape (§5) is engine-defined.** The viewer is tolerant: for
   requirement/test/workitem/release/artifact nodes it first looks the entity up
   in the model by `data.id`, then by the node id with any `prefix:` stripped
   (`req:SHT3X-REQ-001`), then by the first token of the label. Artifact nodes
   read `data.role`, `data.path`, `data.sha256`. Suggest the engine always sets
   `data.id` for requirement/test/workitem/release nodes.
2. **Ids of derived nodes.** The viewer never relies on a scheme, but uses
   `findNodeFor()` (data.id, id, stripped id, label prefix) to select e.g. a
   requirement from the palette.
3. **Labels of requirement/test/release nodes.** If a label starts with an
   id-like token (`SHT3X-REQ-001 Soft reset`) the node shows the id in
   monospace on its own row; otherwise the label alone.
4. **Group status.** `status` on a `group` node (e.g. a verify env group in the
   `tests` facet) is shown as a dot in the group label if present.
5. **Module with zero facets.** `defaultFacet` may be `""`; the view slug is then
   `<module>--none`, and the canvas shows an empty state.
6. **Direction.** `direction` is honoured. Exceptions (layout hint only, the
   model is untouched): on phones a RIGHT facet whose laid-out width is > 2.2x the
   viewport is laid out DOWN; on desktop, if the authored direction would only
   fit at an unreadable zoom (< 0.7) and the other direction fits >= 1.35x
   better, the other one is used.
7. **`facet.layout`.** Used only when every non-group node has a position;
   group boxes are then the bounding box of their members. Edges use smoothstep
   routing in that case (ELK routes otherwise).
8. **Approval in static mode.** Stored in memory (and in the host snapshot),
   keyed by `module|facet:<facet>#<node>` -> node hash, so a node whose hash
   changes later shows as changed again.
9. **Thread reply in static mode.** The reply box is shown in both modes; in
   static mode replies are local previews, clearly labelled. (Work-item threads are
   not feedback; the reply box stays.)
10. **`implements` interfaces** and `requires` link to the defining module's
    `interfaces` facet when it exists.
11. **`FacetDraft` has no TypeScript shape in SPEC §5.** The viewer types it from the
    §3.2 YAML: `{devkit?, facet, updated?, by?, nodes: [{op, id, kind?, label?, text?, x?, y?}],
    edges: [{op, id, from?, to?, kind?, label?}]}`. It writes `op: edit` for blocks only;
    links are added or removed. A new link gets `kind: flow`.
12. **Draft blocks are placed, not laid out.** Added blocks sit at their `x, y` (canvas
    coordinates of the ELK or authored layout) and can be dragged; the real facet keeps its
    layout so a sketch never reshuffles the diagram. A renamed block grows around its
    centre and may overlap a neighbour until an agent formalizes it. Draft links have no
    route (plain curve).
13. **Removed blocks stay visible**, faded, struck through and outlined red, with their
    links dashed red, so the human sees what goes. "Keep block" in the menu undoes it.
14. **Feedback counts on module blocks** include feedback left on the target module
    itself (no `block`); the inspector lists the same items. Block feedback matches when
    `block` equals the node id and `facet` is absent or equal.
15. **Live drafts**: the viewer keeps its own copy of a draft while a PUT is pending or in
    flight and drops it on the next model refresh, so the engine's file wins after that.
    Two viewers editing the same facet: last write wins (no merge).
16. **Static mode storage**: feedback and drafts go to `localStorage` keys
    `devkit.feedback.v1` and `devkit.drafts.v1`, not scoped per workspace; a different
    model opened from the same origin sees them. Feedback ids are `FB-<yyyymmdd>-<4 hex>`
    made in the browser; the engine makes its own in live mode.
17. **Markdown**: links never navigate (the hash is the view); the target shows on hover.
    Images render as `[image: alt]` (no network, single file). The engine drops a section's
    first heading (SPEC §3); the viewer renders what it gets.
18. **Keyboard pane menu** (`Shift+F10` with nothing selected) has no click point, so
    "Add block here" puts the block at canvas origin.
19. **Phone**: the right-click menu needs a long-press that React Flow does not map to
    `contextmenu` on every phone browser; sketching on a phone is not designed or checked.
20. **Style set is duplicated.** `src/lib/shapes.ts` mirrors the enums in
    `foundation/schemas/facet.schema.json`; a value added to the schema needs a shape or icon
    here too (the viewer ignores what it does not know).
21. **Text in a diamond, cloud or circle** is laid out in the box's inner rectangle; with 3
    lines the first and last line can touch the diagonal edges.
22. **Hub note targets**: a block is recognised by its canvas node; modules, facets, docs and
    thread items by `data-pick` on tree rows, crumbs, facet pills, block text, READMEs and
    threads; anything else is an `element` with a short CSS path, which can go stale when the
    layout changes. No automatic screenshot: the owner pastes one (no capture library, single
    file, no network).
23. **Static hub notes** go to `localStorage` `devkit.inbox.v1` and are never sent anywhere.
24. **"Change digest since last visit" is per browser.** The viewer stores a fingerprint of the model
    (module, README, authored block hashes; item status and thread length; feedback status) in
    `localStorage` `devkit.away.v1:<workspace>` when you mark it seen; the digest is the
    difference. A second browser has its own; a cleared storage starts fresh (first visit shows
    nothing). Derived facets are left out (they follow the files and would be noisy).
25. **Asks join no release.** A point-and-tell item is `planned` with no `release` (scopes stay
    locked); the director plans it. Blocks carry no mark for pending asks yet; they show in
    Progress and in the item thread.
26. **Top-bar panels portal to `body`.** The header's backdrop blur makes it the containing
    block of `position: fixed` children, so a panel inside it would collapse.
27. **System view and the module tree overlap in purpose.** On desktop the rail (module tree)
    and the system subject list both show; collapse the rail for room. The system facet is
    laid out by ELK like any other; a large workspace gets the partial-frame start + minimap.
28. **Phone primary bar** is one horizontally scrolling row (tabs, then badges, then links) to
    keep the canvas tall; badges and links need a swipe.
29. **Agents** come only from the live API; the static build shows no badge (there is no feed).
30. **Sketch marks cannot be moved or resized yet**; delete and redraw. Pen strokes keep every
    pointer sample (schema caps at 2000 points). Notes are plain text, not markdown.
31. **The System view folds the module tree** while its subject list shows and opens it again
    when you leave; opening the tree by hand on the System view keeps it open until you leave.
32. **Unit tests use vitest 2.1** (Vite 5 peer). The engine is on vitest 5, which needs Vite 6+;
    moving the viewer to Vite 6 is a separate change.
33. **Two fixtures.** The engine's `mini.model.json` (a real `devkit export`) is too thin for the
    behaviour checks (7 modules, 2 items, 1 doc, no feedback, drafts or reviews), so those stay on
    `tools/make_fixture.py`; the engine export gets its own pass that renders every module and facet
    (review finding 14, partly). Growing the mini workspace would let more checks move over.
34. **Bars compose widgets from other ui files** (TopBar: Note, Progress, Away; PrimaryBar: Agents
    badge; inspector: CodeLink). They are widgets, not screens; no screen imports another.
35. **Repo versions come from `workspace.repos`** (SPEC §5 `RepoView`), not from the module view,
    which never had `version`; the contract types caught the viewer reading it (WI-0038).
36. **The fixture does not match the contract everywhere** (it lacks `entries`, `sinceApproval`,
    `verify[].key`): the types are compile-time only. Replacing the Python generator by an engine
    export (NOTES 33) fixes it.
37. **Chat threads are per agent id**; the director's thread is always listed. Work events in a
    thread are matched by `from` (`<id>` or `agent:<id>`); an agent that reports under another name
    shows only its chat messages. One SSE connection carries `changed`, `agents` and `chat`.

