# Dev Kit viewer

Infinite-canvas, drill-down, multi-facet diagram explorer for a Dev Kit workspace.
It reads **only** the engine's `model.json` (SPEC §5) — nothing else.

Everything is a module; every module has facets (views); a block opens into the
same kind of diagram one level deeper.

## Run

```sh
npm install
npm run dev          # static mode, http://localhost:5173
npm run dev:live     # live mode; proxy /api to the engine (see below)
npm run build        # -> dist/index.html (one self-contained file)
npm run build:live   # same, but fetches /api/model at start
npm run build:site   # -> dist-site/index.html, no model: the template `devkit site` inlines a model into
```

`npm run build` type-checks (TypeScript strict) and then emits a single
`dist/index.html` with all JS/CSS inlined and no external requests. Open it
from disk (`file://…/dist/index.html`) or host it anywhere.

## How the model gets in

| mode | source | approvals / replies | feedback (SPEC §2.5) | drafts (SPEC §3.2) |
|---|---|---|---|---|
| static (default) | baked in at build time: `viewer/model.json` if it exists, else `viewer/fixtures/model.json` | in memory; the UI says "preview — not saved" | browser local storage; the UI says "this browser only" | browser local storage |
| live (`VITE_DEVKIT_LIVE=1`) | `GET /api/model` at start; refetch on SSE `GET /api/events` event `changed` | `POST /api/approve` / `POST /api/revoke {module, scope}` (scope `module` or `facet:<facetId>#<nodeId>`) with the passcode session token (SPEC §4.10); `POST /api/work/:id/thread` | `POST /api/feedback {module, facet?, block?, text}` | `PUT /api/drafts {module, facet, draft}` (debounced 600 ms; empty deletes), `DELETE /api/drafts?module=&facet=` |

To show the real workspace: drop the engine output at `viewer/model.json` and
run `npm run build`. That's all. (The resolution is done by the small
`virtual:facet-model` plugin in `vite.config.ts`.)

For `npm run dev:live`, add a proxy to `vite.config.ts` (`server.proxy = { '/api': 'http://localhost:<engine-port>' }`)
or serve `dist/` from the engine so `/api/*` is same-origin.

## Routing and host constraints

- The URL hash is a plain slug per view: `slug(moduleId) + "--" + slug(facetId)`
  where every char outside `[a-z0-9]` becomes `-` (e.g. `#fw-drv-sht3x--runtime`).
  No `#/path`, no query, no pushState; reload and back/forward work.
- No `alert/confirm/prompt`, downloads or `window.open`. Local storage is optional: static feedback and drafts
  use it when it works and stay in memory when it does not.
- Host-driven reload: registers `window.claude?.hot?.snapshot(() => state)` and
  boots through `window.claude.hot.ready(start)` when present; works when
  `window.claude` is undefined.

## Using it

- **Primary bar** (DIA-15), under the top bar: tabs **Docs** (each repo's own README, DOC-9),
  **System** (the root's derived `system` facet), **Work**, **Releases** (progress per release),
  **Dev kit** (versions, import); the active tab is underlined in the accent colour. Then
  badges (dev kit version, status, tests passed/total, open items) and quick links (get started,
  every repo with its version). On a phone it is one scrolling row.
- **Agents** (live only, WRK-14, SPEC §4.5): a badge in the primary bar counts running agents
  (amber when one has been quiet 15 min); its panel lists each agent with role, item, release,
  what it is doing, last report and state, plus the releases being worked on with progress.
  Fed by `GET /api/agents` and the SSE `agents` event, polled every 20 s as a fallback.
- **Chat** (live only, WI-0018, SPEC §4.6): the `chat` badge in the primary bar opens a thread per
  agent, the director first. Messages are markdown; a message can name a work item. The same thread
  shows that agent's reports and open questions and, for the director, every point-and-tell ask and
  open question, so nothing needs a terminal. Opening a thread marks it read; replies arrive over SSE.
- **System view** (DIA-14): the whole workspace on one canvas — repos and subsystems as nested
  containers, modules as cards with rows (provides ⇥, requires ⇤, tests, version), `uses`
  wiring; the subject list and legend sit beside it (folded on phones). A card or container
  opens its module.

- Click a block: the popup (desktop side panel, phone sheet) shows its label and markdown
  text first (`node.doc`, DOC-7); a module block without a doc shows that module's README;
  inline `detail` is a fallback, marked `inline`. Ids, hash, files, review state, feedback
  and "opens" links sit behind **Details** (DOC-8), which stays open once opened.
  **Open** (or double-click) drills in.
- Each kind has its own shape (DIA-11): decision diamond, store cylinder, data
  parallelogram, doc document, note sticky note, ISR hexagon; cards for the rest. A node's
  `style` (SPEC §3: `shape`, `accent`, `icon` from a fixed set) overrides the shape and adds
  an accent colour and icon; rich cards (module, requirement, test, work item, release,
  artifact, group) only take the accent. Unknown values are ignored. Set in `src/lib/shapes.ts`.
- Blocks carry no buttons (DIA-10). State is colour + icon, explained by the legend under
  the module tree: changed / new / approved, test and module status, open-feedback count,
  draft added / edited / removed.
- **Right-click** a block: Open, Leave feedback…, Approve block (and Approve module on a
  module block), Edit text / Rename, Delete (draft), Copy id. Right-click a link: Delete
  link. Right-click the canvas: Add block here, Leave feedback on this module…, Approve
  module, Discard draft. `Shift+F10` or the menu key opens it from the keyboard; arrows
  move, `Enter` runs, `Esc` closes.
- **Sketching** (authored facets only; derived facets are read-only): double-click the
  canvas to add a block, drag from a block's edge dot to another block to link them,
  `Delete` removes the selected block. Every edit is a draft op shown dashed pink over the
  facet, never written into it; the bar above the canvas counts the changes and has
  **Discard**. An agent formalizes the draft (DIA-9).
- **Request agent work…** (right-click a block or the canvas, WRK-12): one sentence becomes a planned
  work item bound to that place, or an `ask` on an open item for it. Live: `POST /api/ask`
  (SPEC §4.4); static: local storage, "not sent".
- **Progress** (top bar, WRK-11): open items by topic, who is on each, the last report and its
  files, open questions with context, what blocks an item, asks not started. A row opens the item.
- The work view groups items by `topic` (WRK-10); a work item's popup shows every repo and
  module it touches (**Touches**), and its thread shows report files and ask places.
- **Since last visit** (top bar, WI-0013): on return, the digest of what changed since you
  last clicked **Mark all seen** — new modules, README changes, changed blocks, new or moved
  items, new questions and reports (with files), new or resolved feedback — plus what waits
  for your review. Each line jumps there. Remembered in this browser.
- **Note** (top bar, WI-0029) is feedback on the hub itself, for the director: click it, then
  click one or several things on the page (blocks, tree rows, facet pills, docs, threads, any
  element; click again to drop), **Write note**, paste or add images, **Send**. Live: `POST
  /api/inbox` into `.devkit/records/inbox/` (SPEC §4.2); static: kept in local storage, says "not sent".
  While picking, clicks pick instead of acting; `Esc` leaves.
- **Sketch** (DIA-12, any view, derived too): the tool column beside the zoom buttons (one pen
  button on phones) draws sticky notes, boxes, ellipses, arrows and pen strokes over the blocks,
  in the draft colour. They are `marks` in the facet's draft (SPEC §3.2), never blocks; on a
  derived view they are the only edit. Right-click a mark to edit or delete it; `Esc` puts the
  tool away. Live, the first save files a work item so an agent tidies the sketch.
- **Feedback** (top bar) lists every item, open first; click one to jump to its block.
  The inspector shows a block's feedback read-only; agents resolve it (WAY-9).
- `N to review` steps through changed/new blocks.
- Keyboard: `⌘K`/`Ctrl+K` or `/` search, `Esc` close, `Backspace`/`Alt+↑` parent,
  `[` `]` previous/next facet, `f` fit view.

## Files

Split by concern (WI-0039); `ui` never imports `canvas`, and components read the build mode from the
store (`useLive`), never from the API module.

- `src/types.ts` — re-exports the model and file types from `contract` (WI-0038) and adds
  only viewer and API-only shapes; `lib/shapes.ts` and `lib/measure.ts` take their sets from there
- `src/store/` — zustand store in slices: `navigation` (model, view, selection, panels, toasts),
  `review` (approvals, replies), `feedback`, `drafts` (debounced live writes); `selectors` (hooks);
  `state` (the shape)
- `src/lib/` — no React: `model` (index, slugs, drill targets), `draft` (ops and merge), `layout`
  (ELK), `measure` (block sizes), `shapes` (DIA-11), `away` (digest), `code`, `md`, `source` (the only
  API module), `theme`, `actions`
- `src/canvas/` — `Canvas` (layout + React Flow), `elements` (nodes and edges), `framing`, `editing`
  (handlers and menus), `Controls`, `Sketch`, `nodes`, `edges`
- `src/ui/` — bars, panels and pages; `inspector/` (block, module, work item, entities, feedback);
  `Menu.tsx` (right-click menu, dialogs)
- `src/**/*.test.ts` — unit tests for `lib/` (vitest, `npm test`; part of `npm run check`)
- `tools/make_fixture.py` — generates `fixtures/model.json` (27 modules, every node/edge kind and status,
  doc markdown, READMEs, open and resolved feedback, one facet with a draft)
- `tools/shoot.py` — headless-Chrome screenshots (`shots/`) and behaviour assertions, in three passes:
  - **rich fixture** (`dist-check/`, `fixtures/model.json` from `tools/make_fixture.py`): every
    behaviour check — review, drafts, sketches, feedback, asks, progress, away, shapes, phone;
  - **engine export** (`dist-check-mini/`, `../engine/test/fixtures/mini.model.json`, regenerate with
    `node engine/scripts/viewer-fixture.mjs`): every module and facet of a real `devkit export`
    renders every block, popups, doc text, hashes, badges, system, releases and docs pages;
  - **live** (`dist-check-live/` against a small fake engine): agents and chat over the API and SSE
- `module.yaml`, `facets/*.facet.yaml` — the viewer described as a Dev Kit module
