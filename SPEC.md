# Dev Kit — contract (v1)

Name: **Dev Kit**. A platform for building software with LLM agents, where every
part of a project is a **module**, every module carries its own design/verification record as plain
files, and an **engine** turns those files into a navigable multi-facet diagram
model for humans (web canvas) and LLM agents (MCP/API).

This file is the single contract between the engine, the viewer, and the
content (foundation, plus the firmware sample that exercises it). If something here is ambiguous, pick the
simplest reading and note it in `NOTES-<your-part>.md` at the workspace root.
Do NOT change the contract unilaterally.

Workspace root: `.`

## 0. Principles (these drive every decision)

1. **Everything is a module.** Workspace, repo, subsystem, driver, interface,
   doc set, even a philosophy — all are modules. A module is a directory with a
   `module.yaml`. Nesting = directory nesting.
2. **Without the engine, a repo is still a normal repo.** All Dev Kit files are
   plain YAML/JSON/Markdown beside the code. Nothing in the build depends on
   the engine. Tooling independence of source code and tests.
3. **Semantic model, not drawings.** Humans/LLMs author *facets* (nodes+edges
   with meaning). Layout is separate and optional. The LLM never "redraws".
4. **Authored vs derived.** Design intent (runtime flow, workflow) is authored.
   Machine truth (file anatomy, requirement tracing, test status, interface
   wiring) is *derived* by the engine from manifests — never hand-drawn.
5. **Content-addressed trust.** A module has a hash of its files. Verification
   records (the *traveler*) and block approvals are bound to hashes. Unchanged
   hash => still verified, no re-test. Changed hash => stale, visibly.
6. **Dependencies are interfaces, injected by the composer.** A module
   `requires` an interface; the product (composition root) instantiates and
   passes it in. Modules never reach for a concrete peer.
7. **Portable modules.** Copy the module directory (+ the interface modules it
   requires) to another workspace and it works, docs/tests/traveler included.
8. **Planned releases only.** Work happens in work items; work items belong to
   a release; a release's scope is locked before work starts.

Terminology (ISO/IEC/IEEE 42010): a *facet* is a **view**; its `viewpoint`
says what kind of view it is.

## 1. Workspace file — `devkit.workspace.yaml` (root)

```yaml
devkit: 1
name: devkit
title: Dev Kit — sample workspace
summary: one line
foundation: devkit/foundation   # optional; where schemas + standards live (relative, or absolute for an
                                # installed dev kit); default `foundation`
repos:                      # each is a repo root (here: folders; in real life separate git repos, LAY-9)
  - { id: devkit, path: devkit }
  - { id: core,   path: core }
  - { id: thermo, path: projects/thermo-alarm }
work: work                  # work items + releases dir
facets: facets              # optional authored facets for the workspace root module
```

The engine synthesizes a root module with id `workspace` from this file. Each
repo path must contain a `module.yaml` (the repo is a module). Schemas are read
from `<foundation>/schemas/`; any missing there fall back to the engine's
bundled copy. A schema file that is there but cannot be compiled is the error
`schema-unusable` (the fallback is still used meanwhile); a schema found nowhere
fails every check of its file type rather than passing it. An artifact that
cannot be read is the error `artifact-unreadable` and is left out of the hash.

### 1.1 Repo versions — `version:` in the repo's `module.yaml`

A repo (not a module, VER-5) carries a version `MAJOR.MINOR.PATCH`, each part
0–65535, no leading zeros (VER-1). It is the `version:` field of the module.yaml
at the repo root; `version:` on any other module is the error `repo-only-field`,
a malformed one `version-invalid`. Each recorded version has a **version
manifest** (engine-written JSON, committed, never hashed) in the repo's work dir
(§4.1): `<repo work>/versions/<version>.json`, default `<repo>/work/versions/`.

```json
{ "devkit": 1, "repo": "devkit", "version": "0.4.1", "previous": "0.4.0",
  "at": "2026-12-19T18:00:00.000Z", "by": "human:dev",
  "modules": { "devkit": "sha256:…", "engine.core": "sha256:…" } }
```

`modules` is the hash (§2.3) of every module of the repo at that version, so a
version names exact module states (REV-3). The CLI writes both files:

- `devkit version [<repo>]` — each repo's version and the modules whose hash
  differs from its current version's manifest.
- `devkit version <repo> bump patch|minor|major [--by <name>]` — VER-2..4: patch
  +1; minor +1 and patch 0; major +1, minor and patch 0. Writes `version:` (the
  YAML's comments kept), then the manifest of the new version, hashed after the
  module.yaml change. Refuses to overwrite an existing manifest or to pass 65535.
- `devkit version <repo> set <x.y.z> [--by <name>]` — sets a starting point (or
  re-records the current version) and writes its manifest.

`<repo>` is the repo id from the workspace file or its root module id. A repo
whose version has no manifest gets the info `version-manifest-missing`; a
manifest whose file name or `repo` disagrees gets `version-manifest-name` /
`version-manifest-repo`. When any module of the repo has a hash other than the
one in the current version's manifest, validate warns `version-not-bumped`
(VER-2: bump PATCH before committing) and the repo's model entry lists them in
`changed`. The model carries each repo's version (§5); the hub shows it on the
dev kit page.

### 1.2 Dev kit in use

The model's `workspace.devkit` says which dev kit is in use (WI-0027): the
`foundation` dir the workspace reads (its `foundation:`), the dev kit that holds
it (`installed`: the parent dir of that foundation, when it has a module.yaml —
its path, repo id if it is a repo of this workspace, and `version:`), and the dev
kit the engine itself runs from (`engine`: path, version). `same` is true when
they are one directory. Paths are relative to the workspace root (with `..`
when outside it), so an exported model reads the same on every machine. If the two versions differ, the info `devkit-version-differs`.

### 1.3 Import a repo — `devkit import`, `POST /api/import`

Which repos a workspace holds is the director's choice; none is required and
there is no order (WAY-15). `devkit import <url> [--id <id>] [--path <dir>]
[--branch main]` (or the hub's dev kit page, `POST /api/import {url, id?, path?,
branch?}`) clones the repo on the server — `git clone --branch <branch>
--recurse-submodules` — into `<path>` (default `repos/<id>`, `id` default from
the URL) and appends `{ id, path, url }` to `repos:` in this file, comments
kept. The repo must have a `module.yaml` at its root, or the clone is removed
and the import fails. Its docs, work (§4.1) and versions come with it.

Only the owner imports: the URL comes from the owner (CLI or hub), there is no
MCP tool for it, and the server is never bound to a public interface. A URL
with a password or token in it is refused (and is a schema error in this
file): the workspace file is committed, so private repos authenticate through
git's credential helper or an SSH key on the server. Allowed: `https:`,
`ssh:`, `git:` and `user@host:path`; a password in any form (`https://u:p@`,
`ssh://u:p@`, `u:p@host:path`) is refused. `file:` (a local path) only from the
CLI with `--allow-file`, never over HTTP.

## 2. Module manifest — `<dir>/module.yaml`

```yaml
devkit: 1
id: fw.drv.sht3x            # globally unique in the workspace; [a-z0-9._-]
title: SHT3x temperature & humidity driver
kind: driver                # free: repo|subsystem|driver|interface|service|app|port|tool|standard|docs ...
layer: platform             # foundation | platform | product
summary: One line shown on the block.
description: |              # optional markdown
  ...
language: c                 # optional
default_facet: runtime      # optional; else first authored facet, else `overview`
provides:                   # interfaces (ICD) offered
  - id: sht3x_api
    title: SHT3x driver API
    header: include/sht3x.h           # optional path (relative to module)
    summary: ...
    operations:                       # optional
      - { name: sht3x_init, signature: "sht3x_status_t sht3x_init(sht3x_t*, const i2c_bus_t*, uint8_t addr)", summary: "..." }
requires:                   # interfaces to be injected by the composer
  - { interface: "fw.hal.i2c#i2c_bus", as: bus, summary: "I2C master used to talk to the sensor" }
implements:                 # optional: interfaces DEFINED by another module that this module implements
  - "fw.iface.env_sensor#env_sensor"
artifacts:                  # role -> list of paths/globs relative to the module dir
  source: [src/*.c]
  include: [include/*.h]
  requirements: [requirements.yaml]
  testplan: [testplan.yaml]
  tests: [test/**/*]
  fakes: [fakes/*]
  build: [CMakeLists.txt]
  docs: [README.md]
  facets: [facets/*]
verify:                     # verification environments
  - env: host
    title: Host unit tests against fake I2C
    run: "cmake -S test/host -B build/host -G Ninja && cmake --build build/host && ctest --test-dir build/host --output-on-failure"
  - env: "hw:devkit-a"
    title: On-target sanity on DevKit A
    manual: true
    procedure: test/hw/README.md
```

Rules
- Parent = nearest ancestor directory with a `module.yaml`; repo roots' parent is `workspace`.
- A child module's files are NOT part of the parent's artifacts/hash (engine excludes any path inside a nested module dir).
- Always excluded from artifacts/hash: `traveler.json`, `module.lock.json`, `build/`, `node_modules/`, `dist/`, `.git/`, `*.layout.json`.
- `module.yaml` itself is always included in the hash (role `manifest`).
- Roles are free strings; the standard ones are those above, plus `deliverable` (what the repo ships, MOD-14) and `tools` (scripts people run, MOD-13).
- `entries:` (MOD-12) lists the module's entry points other than its APIs:
  `- { kind: task, id: monitor, title: Monitor, period: "1 s", runs: monitor_task, summary: … }` (a task runs on
  its own schedule: `period` is free text — "20 ms", "loop", a cron line) and
  `- { kind: hook, id: timer, trigger: "1 ms timer interrupt", runs: app_timer_isr }` (a hook runs when something
  happens; `trigger` required). Every `provides` interface is an api entry point. The model gives each module
  `entries: {kind: task|hook|api, id, title, summary?, period?, trigger?, runs?, interface?}[]`; ids are unique
  per module (`duplicate-entry-id`).
- `kind:` should be a standard module kind (MOD-13): repo, subsystem, standard, docs, interface, driver, service,
  port, board, app, tool, script, firmware, api, protocol; another kind is the info `module-kind-nonstandard`.
- `requires[].interface` and `implements[]` are `"<moduleId>#<interfaceId>"`. Unresolved => diagnostic error.
- `implements` counts like `requires` for the closure hash, and shows as a `provides` edge to that interface in derived facets.

### 2.1 Requirements — `requirements.yaml`

```yaml
requirements:
  - id: SHT3X-REQ-001
    title: Soft reset on init
    text: The driver shall issue a soft reset command during init.
    parent: THERMO-REQ-002        # optional; may live in another module (traceability up)
```

### 2.2 Test plan — `testplan.yaml`

```yaml
tests:
  - id: SHT3X-TC-001
    title: Init sends soft reset
    env: host                      # matches a verify env
    kind: unit                     # unit | integration | hw | formal (a proof, TST-11)
    file: test/host/test_sht3x.c
    function: test_init_sends_soft_reset
    verifies: [SHT3X-REQ-001]
    setup: "Fake I2C records writes"       # optional short text
    checks: ["write of 0x30A2 observed"]   # optional
```

Test executables must print one line per test case to stdout so the engine can
record per-case results: `DEVKIT-TC <TC-ID> PASS` or `DEVKIT-TC <TC-ID> FAIL`.

### 2.3 Lock — `module.lock.json` (engine-generated, committed)

```json
{ "devkit": 1, "module": "fw.drv.sht3x", "hash": "sha256:…", "closure": "sha256:…",
  "files": [ { "path": "src/sht3x.c", "role": "source", "sha256": "…" } ] }
```
- file sha256 = sha256 of bytes (hex).
- `hash` = "sha256:" + sha256 of the lines `"<path>\t<sha256>\n"` for all artifact files sorted by path.
- `closure` = "sha256:" + sha256 of own `hash` + "\n" + the `closure` of every module named in `requires`/`implements` (sorted by module id, each on a line). Cycles => diagnostic error.

### 2.4 Traveler — `traveler.json` (engine-written, committed)

```json
{ "devkit": 1, "module": "fw.drv.sht3x",
  "records": [
    { "env": "host", "result": "pass", "closure": "sha256:…", "at": "2026-12-18T00:00:00Z",
      "by": "engine", "summary": "9/9 cases", "cases": { "SHT3X-TC-001": "pass" } }
  ],
  "approvals": [
    { "scope": "module", "hash": "sha256:…", "by": "human", "at": "…" },
    { "scope": "facet:runtime#poll", "hash": "…", "by": "human", "at": "…" }
  ] }
```
Latest record per env wins. Each env has a **verification key** (MOD-8): the
module's closure plus the env's **identity** — what a result depends on besides
the code: build flags and configuration, toolchain and container image, and for
hardware the board and its firmware. The identity is declared per env name in
the workspace file (shared by every module with that env) and per module, the
module winning per key:

```yaml
# devkit.workspace.yaml
envs:
  host: { image: { file: devkit/tools/Dockerfile }, toolchain: "gcc 12.2" }
# module.yaml
verify:
  - env: "hw:devkit-a"
    manual: true
    identity: { board: devkit-a-rev2, firmware: "1.4.0", flags: { file: CMakePresets.json } }
```

A value is a literal string or `{ file: <path> }` (relative to the declaring
file's dir, inside the workspace; the value is the file's sha256; missing =>
`identity-file-missing`, outside => `identity-outside-workspace`). Key = the
closure when the identity is empty (so records written before the identity
existed stay valid), else `"sha256:" + sha256(closure + "\n" + canonicalJson(identity))`.
A record stores `key` and `identity` when the env has one; records without
`key` are compared by their closure. In the model each `verify[]` entry has
`key`, `identity?`, `record.key`, and, when stale, `why: string[]` ("closure
changed", "toolchain: gcc 12.2 -> gcc 13.1", "image: 1a2b3c4d -> 5e6f7a8b").
`devkit verify` re-runs an env only when its key changed (or `--force`) and
prints why it ran. Env status:
- `verified`  — latest record result pass AND its key == the current key
- `stale`     — record exists but its key differs
- `failed`    — latest record result fail and closure matches
- `unverified`— no record
Module status: `none` if no verify envs; `verified` if all envs verified;
`failed` if any failed; `stale` if any stale (and none failed); `partial` if some
verified and the rest unverified; `unverified` otherwise.

Block approval: node hash = sha256 (first 16 hex) of canonical JSON of
`{kind,label,detail,doc,docText,module,facet,source,group,style}` (`docText` = the resolved
markdown section, so editing a block's text in the markdown re-opens it) + sorted outgoing edges
`[to,kind,label]`. Node `review` = `approved` if an approval with scope
`facet:<facetId>#<nodeId>` has the same hash; `changed` if an approval exists
with a different hash; `new` if none. Derived facets => `n/a`.

Since last approval: a module-scope approval also carries `files` (path -> sha256
of every artifact at approval time). The model gives each module `sinceApproval`:
`null` if there is no such approval, else `{at, by, changed:[{path, change}]}` with
`change` = `added` | `modified` | `removed` against the current artifacts. The
engine keeps a copy of each approved file in `<data dir>/approved/` so `GET /api/diff?module=<id>&path=<file>` can return
a unified diff of approved vs now.

Review marks do not live in the repos. Approvals are written to
`<data dir>/reviews.json` (`{modules: {<id>: [approval…]}}`), never to
`traveler.json`; approvals already inside a traveler are still read when the
data dir has none for that module. Data dir = `$DEVKIT_DATA`, else
`<root>/.devkit` (ignored by git).

### 2.5 Feedback — `<module>/feedback.yaml` (written by the viewer and agents, committed, never hashed)

Feedback lives in the repo of the module it concerns (WAY-9). It is feedback:
not a work item and not an order. An agent reads it through the engine, acts on
it inside planned work, and marks it resolved with a note.

```yaml
devkit: 1
module: fw.drv.sht3x
items:
  - id: FB-20261219-a1b2        # FB-<yyyymmdd>-<4 hex>, unique in the file
    at: "2026-12-19T10:00:00Z"
    by: human                   # human | agent
    facet: runtime              # optional: the facet the block is on
    block: trig                 # optional: node id; none = the whole module
    text: "Name the retry limit here."
    status: open                # open | resolved
    resolution: "Added RETRY_MAX to the doc."   # set when resolved
    resolved_at: "2026-12-19T11:00:00Z"
    resolved_by: agent
```
API: `POST /api/feedback {module, facet?, block?, text}` -> the new item;
`POST /api/feedback/resolve {module, id, resolution}`. MCP: `devkit_feedback_list`,
`devkit_feedback_resolve`. The model carries all items as `feedback` (with `module`),
oldest first. A static (non-live) viewer keeps feedback in browser local storage.

### 2.6 Writes — one safe store (WI-0036, D-109)

Every file the engine writes goes through one module (`engine/src/write/files.ts`):
atomic (a unique temp file beside the target, then rename), confined to the
directory the write belongs to after resolving symlinks (never through a
symlink). Record files are read strictly: a missing file is new, but one that
cannot be read or is invalid — `traveler.json` (also against its schema and its
`module`), `<data dir>/reviews.json`, `feedback.yaml`, a work item — is an error
and is left untouched; nothing replaces it with an empty one. One writer at a
time: every read-modify-write holds the workspace write lock
`<root>/.devkit/write.lock` (created with `O_EXCL`, holding `{pid, host, at}`;
taken over when older than 30 s or when its process on this host is gone; a
writer that waits 5 s gives up with an error). `devkit verify` re-hashes after a
run and records nothing if the env's key moved during it (outcome `changed`),
kills the run's whole process group on timeout, and keeps only the last 64 kB of
output (case lines are parsed as they stream).

## 3. Facets — `<module>/facets/<id>.facet.yaml`

```yaml
devkit: 1
id: runtime
viewpoint: runtime
title: Runtime flow
summary: What the driver does when asked for a measurement.
direction: RIGHT            # RIGHT | DOWN (layout hint)
nodes:
  - id: start
    kind: start
    label: measure()
  - id: trig
    kind: step
    label: Send single-shot command
    detail: "Writes 0x2400 (high repeatability, no clock stretching)."   # markdown
    source: [src/sht3x.c]
  - id: i2c
    kind: interface
    label: i2c_bus
    module: fw.hal.i2c           # drill target: open that module
  - id: sub
    kind: module
    label: SHT3x driver
    module: fw.drv.sht3x
    facet: "fw.drv.sht3x#runtime"   # optional exact facet to open ("#id" = same module)
  - id: grp
    kind: group
    label: Measurement
edges:
  - { from: start, to: trig, kind: flow }
  - { from: trig, to: i2c, kind: uses, label: write }
```
Node fields: `id` (unique in facet), `kind`, `label`, optional `doc`, `detail`,
`module`, `facet`, `source[]`, `group` (id of a `group` node), `tags[]`,
`style`.

Each kind has its own shape and icon in the viewer (DIA-11). `style` is an optional
look hint from a fixed set, checked by the facet schema; the kind still says what
the block is, and `style` is part of the node hash:
```yaml
  - { id: q, kind: store, label: Event queue, style: { shape: queue, accent: amber, icon: database } }
```
| key | values |
|---|---|
| `shape` | `box rounded pill diamond hexagon parallelogram cylinder document note cloud circle actor queue` |
| `accent` | `default teal lime amber sand red grey` |
| `icon` | `none clock zap plug file terminal book user bot lock database cpu radio cloud bell gear shield bug globe timer flag package` |

Block text comes from markdown (DOC-7). `doc: "<path>#<anchor>"` points at a
section of a markdown file in the module (path relative to the module dir,
usually `facets/<facet>.md`). The section starts at `<a id="<anchor>"></a>` (or
at a heading whose slug is `<anchor>`) and runs to the next anchor or a heading
of the same or higher level; its first heading is dropped (the block label is
the title). A `module` node without `doc` shows the target module's
`README.md`. `detail` is legacy inline text: it still works, the engine warns
`inline-detail`, and the viewer shows it only when there is no `doc`.

### 3.2 Drafts — `<module>/facets/<facet>.draft.yaml` (viewer-written, committed, never hashed)

The canvas is editable, but an edit is a sketch: it is saved as a draft beside
the facet, never into the facet (DIA-9). An agent formalizes it — checks it
against the foundation, fixes scope, flow and wording, writes the facet and its
markdown — then deletes the draft. The human reviews the changed blocks.

```yaml
devkit: 1
facet: runtime
updated: "2026-12-19T10:00:00Z"
by: human
nodes:
  - { op: add,    id: d-1, kind: step, label: "Check CRC", text: "markdown sketch", x: 420, y: 160 }
  - { op: edit,   id: trig, label: "Send measure command", text: "changed wording" }
  - { op: remove, id: old-step }
edges:
  - { op: add,    id: de-1, from: trig, to: d-1, label: then }
  - { op: remove, id: e3 }
```
`PUT /api/drafts {module, facet, draft}` writes it (an empty draft deletes the file);
`DELETE /api/drafts?module=&facet=`. MCP: `devkit_drafts_list`, `devkit_draft_get`,
`devkit_draft_discard` (after formalizing). Block and link ops exist only for authored facets.

**Sketch marks (DIA-12)** — on any view, authored or derived, the owner may draw free marks
over the blocks; they are drafted the same way, shown in the draft colour, and never become
blocks by themselves:
```yaml
marks:                                   # each entry is the mark's current state
  - { op: add, id: m-1, type: note, x: 420, y: 160, w: 170, h: 96, text: "split this into read and parse" }
  - { op: add, id: m-2, type: arrow, x: 300, y: 80, x2: 420, y2: 160 }
  - { op: add, id: m-3, type: rect, x: 100, y: 40, w: 320, h: 200 }      # also: ellipse
  - { op: add, id: m-4, type: pen, x: 0, y: 0, points: [[0,0],[12,8],[30,10]] }
```
A derived facet takes marks only; its draft sits in `<module>/facets/<facet>.draft.yaml`.
`PUT /api/drafts` answers `{draft, item}`: the first save of a facet's draft files a planned
work item bound to it (`place: {module, facet}`, §4.4) so an agent tidies the sketch into the
facet and its markdown; later saves find it open. A static viewer keeps drafts in browser local storage.

Node kinds: `start end step decision task hook isr event state module interface
data store requirement test artifact tool doc note actor group workitem release`.
Edge kinds: `flow data uses provides verifies traces contains event`.

Viewpoints (standard): `overview` (structure/context), `runtime`, `interfaces`
(ICD), `requirements`, `tests`, `anatomy` (files/artifacts), `toolchain`,
`docs`, `workflow` (a process/philosophy), `work`. Custom viewpoints allowed.

Optional layout: `<module>/facets/<id>.layout.json` = `{ "nodes": { "<id>": {"x":0,"y":0} } }`.

### 3.1 Derived facets (engine generates when the module has no authored facet with that id)

- `overview` — one `module` node per child module (drillable), `interface`
  nodes for this module's provides/requires, `uses` edges between children
  according to their requires/provides, `contains` grouping not needed.
  For a leaf module: the module in the centre, provided interfaces, required
  interfaces (drillable to the providing module).
- `interfaces` — if provides/requires non-empty: interface nodes with
  operations in `detail`.
- `requirements` — if any requirements: `requirement` nodes, `traces` edges
  child->parent (a parent in another module appears as a requirement node with
  `module` set for drill), `test` nodes with `verifies` edges.
- `tests` — if any tests: `group` per verify env, `test` nodes inside with
  per-case status from the traveler, `verifies` edges to requirement nodes.
- `anatomy` — `group` per artifact role, `artifact` node per file (label =
  path), plus `artifact` nodes for `module.lock.json` and `traveler.json` if present.
- Entry points and tools in `overview` (MOD-12, MOD-13): each task is a node of kind `task`
  (`entry:<id>`, style pill / timer / teal) and each hook a node of kind `hook` (hexagon / zap /
  amber), with a `flow` (task, label = period) or `event` (hook, label = trigger) edge to the
  module in a leaf overview; provided interfaces carry the tag `api` and the plug icon. Files of
  role `tools` are `tool` nodes (`tool:<path>`, group `tools`, `source: [path]`) whose `detail` is
  the script's leading comment (at most 8 lines).
- `deliverables` (repo modules only, MOD-14) — group `ships`: an `artifact` node per file of
  role `deliverable` in any module of the repo (`module` set when it is another module's); group
  `records`: the repo's releases, a `data` node per version manifest (`traces` edge from the
  release `R-<version>`), a `doc` node per release report (`traces` edge from its release), and
  `approvals` / `travelers` nodes listing which modules have them.
- `system` (root module only, DIA-14) — the whole workspace on one canvas: each module
  with children is a container (`group` node `box:<id>`, with `module` set so it opens),
  each leaf a `module` card `mod:<id>`, nested as in the tree. `data` of both carries the
  card rows: `{kind, layer, version?, repo?, provides: [id], requires: [ref], implements: [ref],
  tests: {pass, total}}`. `uses` edges go from a leaf to the module implementing an
  interface it requires, else the one defining it, labelled with the interface id.
- `work` (root module only) — `release` nodes, `workitem` nodes, `contains`
  edges release->item, `traces` edges item->`module` nodes it touches.
Derived facets carry `derived: true`. Authored facet with same id wins.

## 4. Work items & releases — `work/`

`work/items/WI-0001.yaml`
```yaml
id: WI-0001
title: Add CRC check to SHT3x reads
type: feature               # feature | bug | chore
status: in_progress         # planned | in_progress | blocked | review | done
release: R-0.2.0
touches: [fw.drv.sht3x]
topic: sensor-reads         # optional (WRK-10): a flow or theme, lowercase slug; the work view groups by it
owner: "agent:fw-worker"
summary: ...
thread:                     # the focused per-item conversation
  - { at: "2026-12-10T10:00:00Z", from: orchestrator, kind: note, text: "..." }
  - { at: "...", from: "agent:fw-worker", kind: question, open: true, text: "..." }
  - { at: "...", from: human, kind: answer, text: "..." }
  - { at: "...", from: "agent:fw-worker", kind: report, text: "CRC in, tests next.", files: [core/drivers/sht3x/src/sht3x_crc.c] }
```
Thread kinds: `note question answer decision report ask status`. A `report` lists in
`files` every file the reporter created or changed, relative to the workspace root (WRK-11);
MCP `devkit_work_report`. The derived `work` facet puts each topic's items in a `group`
node `topic:<topic>`.
`work/releases/R-0.2.0.yaml`
```yaml
id: R-0.2.0
title: ...
status: locked              # planning | locked | in_progress | released
locked_at: "…"
items: [WI-0001, WI-0002]
scope_hash: "sha256:…"      # sha256 of sorted item ids joined by "\n", set when locked
goal: ...
```
Validation: an item with status in_progress/review/done must belong to a
release whose status is not `planning`; a non-planning release whose current
item list hash != `scope_hash` => error `release-scope-changed`; an item whose
`release` doesn't list it => error.

### 4.1 Work lives in the repo it is about (WRK-13)

Each repo may hold its own work dir with the same layout (`items/`,
`releases/`, and `versions/` from §1.1). It is the `work:` field of the repo's
root module.yaml (a path inside the repo; `work:` on any other module is
`repo-only-field`, a path leaving the repo `work-outside-repo`, a missing dir
`work-dir-missing`), else `<repo>/work/` if that directory exists. The
workspace file's `work:` holds only director-level items.

The engine reads the workspace work dir first, then each repo's in repo order,
and merges them into one set: ids are unique across the whole workspace
(`duplicate-work-item-id`, `duplicate-release-id`; the first one read wins), an
item may name a release in another repo, and every check above applies to the
merged set. A repo's work dir is never part of any module's artifacts or hash.
Writes (thread posts) go to the file where the item lives. In the model, each
item and release carries `repo`: the repo id, or `null` for the workspace's.

### 4.2 Director inbox — `<workspace work dir>/inbox/IN-*.yaml` (hub-written, never hashed)

The hub's feedback button (WI-0029): the owner picks any elements of the page
(one or a group of blocks, modules, facets, items, docs, or any element), writes
a note and pastes images. It goes to the director, not to a module: the director
reads the inbox, files work items where they belong (tool feedback to the dev
kit, WAY-14) and marks the entry filed. Images sit beside the entry.

```yaml
devkit: 1
id: IN-20261219-a1b2            # IN-<yyyymmdd>-<4 hex>
at: "2026-12-19T10:00:00Z"
by: human
status: new                     # new | filed
text: "These two blocks say the same thing."
url: "#fw-drv-sht3x--runtime"   # the hub view it was left on
targets:                        # kind: block | module | facet | item | doc | element
  - { kind: block, module: fw.drv.sht3x, facet: runtime, block: trig, label: "Send single-shot command" }
  - { kind: element, selector: "header > button:nth-of-type(2)", label: "Changes 0" }
images: [IN-20261219-a1b2-1.png] # png | jpg | webp | gif, at most 4, 5 MB each
filed: { at: "…", by: agent, items: [WI-0031] }   # set by the director; or `note:` when no item was needed
```
API: `POST /api/inbox {text, url?, targets?, images?: [{type?, data}]}` (`data` is
base64 or a `data:` URL) -> `{entry}`; `GET /api/inbox?status=new|filed|all`. MCP:
`devkit_inbox_list`, `devkit_inbox_file {id, items?, note?}`. A static viewer
keeps the note in browser local storage and says it was not sent. The inbox
holds at most 200 unfiled entries; past that a new note is a 400 until the
director files some.

### 4.3 HTTP API limits

A request body is capped (5 MB; 30 MB for `POST /api/inbox` and `POST /api/chat/<agent>`); past the cap the
API stops reading, answers 413 and closes the connection. Any web page can
reach `127.0.0.1`, so only the hub's own origin (`http://<Host>`) and origins
given with `devkit serve --allow-origin <origin>[,<origin>…]`
may call it from a browser: such a request gets its origin echoed in
`Access-Control-Allow-Origin`; any other origin gets no CORS header on a read
and 403 on a write. Requests without an `Origin` (CLI, curl, agents) are not
affected. **Hosts:** the API answers only when the `Host` header names
loopback (`localhost`, `127.0.0.1`, `::1`), the bind address, or a name given
with `--allow-host <name>[,<name>…]` (or `DEVKIT_ALLOW_HOSTS`); anything else is
403, so a DNS-rebinding page (its own name pointed at this address) gets
nothing. `web.sh` allows the bind address (the IPv4 address of `DEVKIT_BIND_IF`,
default `wt0`) and the machine name, plus `DEVKIT_HOSTS`. **Bodies:** every request body
and query is checked against its route's schema and one shared limits table
(ids 200, text 20 000, `doing` 500, URLs 2 000 characters, 50 targets, 4
images) before any write; a mismatch is a 400 `bad request: <field>: …`.
Optional fields take `null` as "not given". A malformed URL encoding is a 400; an error in any
handler is answered (500) and never stops the server; static viewer files are
served only from inside the viewer dir (403 otherwise).

### 4.4 Contextual work requests (WRK-12)

The owner right-clicks a block, a module or an empty canvas spot and writes one
sentence. `POST /api/ask {module, facet?, block?, text, item?}`:
- with `item` (an open item): appends `{kind: ask, from: human, text, place}` to its thread;
- without: writes a new item in the work dir of the module's repo (§4.1), else the
  workspace's, with the next free `WI-` number:
```yaml
id: WI-0034
title: Split this into read and parse      # the sentence, cut at 80 characters
type: feature
status: planned                            # in no release: the director plans it
touches: [fw.drv.sht3x]
place: { module: fw.drv.sht3x, facet: runtime, block: trig }   # where the owner pointed
summary: Split this into read and parse
thread:
  - { at: "…", from: human, kind: ask, text: "Split this into read and parse", place: { … } }
```
-> `{item, created, entry}`. The place must exist (a block needs its facet). The agent
fills content and tidies; the result comes back as changed blocks to review. A static
viewer keeps the ask in browser local storage and says it was not sent.

### 4.4 Release report — `devkit report <release>` (TST-12, WI-0032)

The release routine is the `release-routine` facet of `foundation.work`. Its
output is one report per release, written to `<work dir the release lives
in>/reports/<release>.md` and `.json` (engine-written, committed with the
release, never hashed); `-o <dir>` writes elsewhere, `--json` prints the JSON.
Scope: every module of the release's repo (all modules for a workspace-level
release) plus any module one of its items touches. Per module: hash, status,
approval, test cases counted by `kind` and result. Per env: the verification
key (§2.4), status, the **action** — `skip` (key unchanged, passing record),
`run` (with why: closure or identity changed, no record, last failed),
`attest` (manual env, a human records it), `none` (no run command) — and the
latest record as evidence (result, by, at, summary). **Blockers** (WRK-6): the
release still `planning` or its scope changed, an item not `done`, a module not
`verified` (or `none`) or not approved. `ready` = no blockers; the command exits
1 while not ready.

### 4.5 Live agent status — `<workspace work dir>/agents/<id>.yaml` (WRK-14, WI-0043; runtime, never hashed, ignored by git)

```yaml
devkit: 1
id: engine-worker              # [a-z0-9._-], stable for the agent's session
role: builder
item: WI-0030                  # optional; `release` defaults to the item's release
release: R-0.5.0
doing: "writing the report tests"
state: running                 # running | waiting | done
started: "2026-12-19T10:00:00.000Z"
updated: "2026-12-19T10:20:00.000Z"
log: [ { at: "…", state: running, doing: "…" } ]   # last 20 reports
```
**Activity log** (WI-0053): `agents/<id>.log.json` beside the status file, a JSON
array of `{at, text, kind}` (kind `step|read|run|spawn|done`, text 1-500
characters), append-only, the last 200 kept; runtime, never hashed, ignored by
git. Written by `devkit agent log <id> "<text>" [--kind k]` or MCP
`devkit_agent {id, log, kind?}`; an append also refreshes `updated` (and
creates a new agent). `devkit agent beat <id>` (MCP `{id, beat: true}`) sets
`updated` only. **Presence:** `online` = `updated` within the last 90 seconds,
so an agent that logs or beats is online and silence means offline.
Agents (or the director for them) post through the engine: `devkit agent
start|status|done <id> [--role] [--item] [--release] [--doing] [--state]`, MCP
`devkit_agent {id, role?, item?, release?, doing?, state?}` (`{list: true}`
returns the feed), or `POST /api/agents` (same body) -> `{agent}`. A report
without `state` keeps the state, except that reporting after `done` means
running again. **Feed:** `GET /api/agents` -> `{at, agents: [AgentStatus &
{stale, online, activity}], releases: [{id, title, status, repo, items, done}]}`; agents most
recently updated first; `stale` = not done and no report for 15 minutes; `online` = updated in the last 90 seconds; `activity` = the last 20 log entries, oldest first;
`releases` = the releases an active agent is on, plus any `in_progress`. Live:
the SSE stream (`GET /api/events`) sends `event: agents` with the same feed as
`data` whenever an agent file or log changes, so each log append is pushed (agent files never trigger `changed`);
without SSE, poll `GET /api/agents`.

### 4.6 Chat with agents — `<workspace work dir>/chat/<agent>.yaml` (WI-0018; runtime, never hashed, ignored by git)

```yaml
devkit: 1
agent: director                     # an agent id, as in §4.5
messages:                           # oldest first, at most 500 kept
  - { id: 1, at: "…", from: human, text: "How far is WI-0001?", item: WI-0001 }
  - { id: 2, at: "…", from: agent, text: "CRC done, tests next." }
  - { id: 3, at: "…", from: human, text: "", attachments: [ { name: shot.png, file: 3-1.png, type: image/png, bytes: 20311, image: true } ] }
read: { human: 2, agent: 1 }        # id of the last message each side has seen
```
The owner writes from the hub; agents are Claude sessions the director runs, and
they read and answer through the engine — the file is the channel, no outside
service. Writing a message moves the writer's own read mark.
**Attachments** (WI-0048): a message may carry up to 4 pasted files (base64 or a `data:` URL, 5 MB
each; the inbox's decoder and limits, §4.2), stored beside the thread as `chat/<agent>/<message
id>-<n>.<ext>` before the thread is written; a message with attachments may have no text. Images
are png, jpeg, webp or gif; any other file is kept as bytes. A message that drops out of the last
500 takes its files with it. Runtime data like the thread: never hashed, ignored by git.
**API:** `GET /api/chat` -> `{at, threads: [{agent, messages, last?, unread: {human, agent}}]}`
(newest thread first; `unread.human` = agent messages the owner has not seen);
`GET /api/chat/<agent>?since=<id>` -> `{devkit, agent, messages, read, unread}`;
`POST /api/chat/<agent> {text?, item?, attachments?: [{name?, type?, data}]}` -> `{message}`, always `from: human`;
`GET /api/chat/<agent>/files/<file>` serves an attachment only when a message of that thread names it
(404 otherwise; never a path outside `chat/<agent>/`): an image inline with its type, any other file
as an `application/octet-stream` download, always with `nosniff` and a sandbox CSP;
`POST /api/chat/<agent>/read` -> `{read, unread}`. Live: the SSE stream sends
`event: chat` with `{at, agent?, threads}` whenever a thread changes (chat files
never trigger `changed`). **MCP:** `devkit_chat {agent, text?, item?, all?, list?}`
— without `text` it returns the owner's messages the agent has not read yet and
marks them read; with `text` it answers as the agent; `list: true` gives every
thread. **CLI:** `devkit chat [list]`, `devkit chat <agent> [--json]`,
`devkit chat <agent> post <text> [--item WI-n] [--as agent|human]`.

### 4.7 Attention queue — `GET /api/attention` (WRK-15, WI-0045; read-only)

One ranked list of everything waiting on the owner, read from the stores above; no store of its
own and no project-specific kinds. Each source gives one kind:

| kind | from | `at` |
|---|---|---|
| `blocked` | a work item with status `blocked` | its last thread entry |
| `review` | a work item with status `review` | its last thread entry |
| `question` | an open `question` thread entry not written by the owner | the entry |
| `decision` | a `decision` thread entry with `open: true`, not written by the owner | the entry |
| `approval` | a module that is `verified` and not approved | its latest verify record |
| `feedback` | an open feedback entry (§2.5) | the entry |
| `inbox` | an unfiled inbox note (§4.2) | the note |
| `chat` | a chat thread with agent messages the owner has not read (§4.6) | the last message |

The owner is a `from` of `human`, `human:<name>` or `owner`. **Rank** = impact × urgency:
impact is the kind's weight (blocked 5, question 4, decision 4, review 3, approval 3, chat 2,
inbox 2, feedback 1) plus 1 when the linked item is in a `locked` or `in_progress` release;
urgency = 1 + min(age in days, 14) / 7, so 1 to 3 (1 when the age is unknown). The linked item
is the item itself, the chat's last message `item`, or the first item an inbox note targets.
**Topic** is the linked item's `topic`, else `general`.

`GET /api/attention` -> `{at, formula, total, groups: [{topic, rank, count, entries}]}`; groups
highest rank first (a group's rank is its top entry's), entries highest rank first. An entry is
`{kind, title, topic, rank, impact, urgency, at, age, source, link}`: `age` in seconds (`null` with
no `at`), `source` `{type: item|module|feedback|inbox|chat, id, module?, item?, agent?, entry?}`
(`entry` = the thread index), `link` the API path that returns the source.

### 4.8 Review backlog — `GET /api/backlog`, `POST /api/seen` (WRK-16, WI-0046)

Work the owner has not looked at since he last marked it seen, for any repo:
- `item`: a work item with status `done` or `review` whose status or thread changed since it was seen;
- `module`: a module whose non-doc artifacts changed (`changed` lists the workspace-relative files
  added, changed or removed since it was seen);
- `doc`: a markdown artifact (`.md`, `.markdown`) of any module whose content changed.

Before an owner's first mark everything is unseen. Each entry is `{kind, id, title, change:
new|changed, seen, changed?, links: {modules, docs, facets, files}, link}`: `facets` as
`<module>#<facet>`, `docs` and `files` relative to the workspace root (an item's `files` are its
reports' files, WRK-11; a doc's `facets` are those with a block whose text comes from it), `link`
the API path of the source. **Seen marks** are records (LAY-12), never source and never hashed:
`<workspace>/.devkit/records/seen/<owner>.json` holds, per item, module and doc, the state it had
when marked and the time (`{devkit, owner, items, modules, docs}`; a module also keeps its file
hashes, so a later change lists its files). Owner ids are `[a-z0-9._-]`, default `human`.

`GET /api/backlog?owner=<id>` -> `{at, owner, total, entries}`, items first, then modules, then
docs, each by id. `POST /api/seen {owner?, items?, modules?, docs?, all?}` records the current state
of those entries (`all`: every entry of the backlog) -> `{owner, marked}`; an unknown id is a 400.

### 4.9 Usage and cost — `GET /api/usage` (WRK-17, WRK-19, WI-0047, WI-0055; read-only)

Token usage is read from the Claude Code session logs: every `*.jsonl` under `<logs>/<project>/`
(subagent logs, three levels down, included). `<logs>` is `DEVKIT_CLAUDE_LOGS`, else `logs:` in
the rates file, else `~/.claude/projects`; `projects:` there limits it to the named folders. The
logs are never written. From each assistant message the engine takes only its `timestamp`,
`sessionId`, `isSidechain`, `message.id`, `message.model` and `message.usage` numbers
(`input_tokens`, `output_tokens`, `cache_creation_input_tokens` as `cache_write`,
`cache_read_input_tokens` as `cache_read`) — never content. A message logged on several lines
counts once (its last line). Parsed files are cached in memory until their size or time changes.

**Attribution.** A message at time t belongs to the items of the agents (§4.5) whose status window
`started`..`updated` holds t, split evenly between those items; the item's release is the agent's
`release`, else the item's. No window: `unattributed`. Its role is `agent` for a sidechain
(subagent) message, else `director`. Shortcut: an agent status keeps only its current item, so an
agent reused for another item moves its whole window to it.

**Rates** — `<workspace work dir>/usage.yaml` (source, committed; the owner fills it):
```yaml
devkit: 1
logs: ~/.claude/projects            # optional
projects: [-home-me-workspace]      # optional; absent = all
rates:                              # USD per million tokens; null = not known
  - { model: model-a, from: "2026-01-01", input: 1.0, output: 2.0, cache_write: 1.5, cache_read: 0.1 }   # example numbers
  - { model: "model-b-*", from: "2026-01-01", input: null, output: null, cache_write: null, cache_read: null }
```
The rate in force is the one with the latest `from` on or before the message's day (an exact
model before a `*` one). A message that uses a token type with no rate, or has no rate at all, is
**unpriced**: counted in `messages` and `tokens`, not in `cost`, and its model is listed in
`unpricedModels`. A broken rates file is an error, never "no rates".

`GET /api/usage?item=&release=&from=&to=` -> `{at, filter, logs: {found, files}, rates: {file,
count}, total, byRole: {director, agent}, byItem: [{item, release, agents, director, agent, total}],
byRelease: [{release, director, agent, total}], byModel, bySession: [{session, role, …}],
unattributed, unpricedModels}`. Each tally is `{messages, tokens: {input, output, cache_write,
cache_read}, cost, unpriced}` (`messages` may be a fraction after a split). `from`/`to` are ISO
times or days (`to` inclusive; a bare day is the whole day); `item` and `release` keep only their
share of each message. An unknown item or release, or a bad date, is a 400.

## 5. Engine output — `model.json` (the ONLY thing the viewer reads)

Typed once in `contract/model.ts`; the file formats of §1–§4 and their fixed sets are generated
from the schemas into `contract/files.generated.ts`. The engine and the viewer import both
(WI-0038); ENG-TC-030 fails when this section, the schemas and the contract disagree.

```ts
interface Model {
  devkit: 1;
  generatedAt: string;
  workspace: { name: string; title: string; summary?: string; root: "workspace"; repos: RepoView[];
               devkit: DevkitView };                       // §1.2
  modules: Record<string, ModuleView>;
  work: { items: (WorkItem & { repo: string | null })[];   // as in §4, plus the repo it lives in (§4.1)
          releases: (Release & { repo: string | null })[] };
  diagnostics: { level: "error"|"warn"|"info"; code: string; message: string; module?: string }[];
  feedback: (FeedbackItem & { module: string })[];         // §2.5, oldest first
}
interface RepoView {                // one per repo of the workspace file, in file order
  id: string; path: string; module: string;  // module = id of the repo's root module ("" if missing)
  summary?: string; url?: string;   // url: where it was imported from (§1.3)
  version?: string;                 // §1.1, from the repo module.yaml
  versions: string[];               // versions with a manifest, oldest first
  changed?: string[];               // modules changed since the current version's manifest (VER-2)
  work: string | null;              // the repo's work dir relative to the workspace root (§4.1)
}
interface DevkitView {              // §1.2
  foundation: string;
  installed?: { path: string; repo?: string; version?: string };
  engine: { path: string; version?: string };
  same: boolean;
}
interface ModuleView {
  id: string; title: string; kind: string; layer: "foundation"|"platform"|"product"|"workspace";
  summary: string; description?: string; language?: string;
  repo: string | null;              // repo id, null for workspace root
  origin: "devkit" | "content" | "workspace"; // DIA-18: inside the dev kit, or the content it organizes (root: workspace)
  path: string;                     // relative to workspace root ("" for root)
  parent: string | null; children: string[];
  provides: { id: string; title?: string; header?: string; summary?: string;
              operations?: { name: string; signature?: string; summary?: string }[] }[];
  requires: { interface: string; as?: string; summary?: string; resolved: boolean }[];
  implements: string[];             // "<moduleId>#<interfaceId>"
  artifacts: { role: string; path: string; sha256: string }[];
  hash: string; closure: string;
  requirements: { id: string; title: string; text?: string; parent?: string }[];
  tests: { id: string; title: string; env: string; kind?: string; file?: string; function?: string;
           verifies?: string[]; setup?: string; checks?: string[];
           result: "pass"|"fail"|"stale"|"not-run" }[];
  verify: { env: string; title?: string; manual?: boolean; run?: string; procedure?: string;
            status: "verified"|"stale"|"failed"|"unverified";
            record?: { result: string; at: string; by: string; summary?: string } }[];
  status: "none"|"verified"|"stale"|"failed"|"partial"|"unverified";
  approved: boolean;                // module-scope approval matches current hash
  entries: { kind: "task"|"hook"|"api"; id: string; title: string; summary?: string;
             period?: string; trigger?: string; runs?: string; interface?: string }[];  // MOD-12, §2
  sinceApproval: { at: string; by: string;
                   changed: { path: string; change: "added"|"modified"|"removed" }[] } | null;  // §2.4; null = never approved
  readme?: string;                  // markdown of the module's README.md, if any
  facets: FacetView[];              // authored first (file-name order), then derived in §3.1 order
  defaultFacet: string;
}
interface FacetView {
  id: string; viewpoint: string; title: string; summary?: string;
  derived: boolean; direction: "RIGHT"|"DOWN";
  nodes: NodeView[]; edges: EdgeView[];
  layout?: Record<string, { x: number; y: number }>;
  draft?: FacetDraft;               // §3.2, authored facets only
}
interface NodeView {
  id: string; kind: string; label: string; detail?: string;
  doc?: { path: string; anchor?: string; markdown: string };  // resolved block text (§3); module path relative to workspace root
  module?: string;                  // drill target module id (validated to exist)
  facet?: string;                   // resolved "<moduleId>#<facetId>"
  source?: string[]; group?: string; tags?: string[];
  style?: { shape?: string; accent?: string; icon?: string };  // §3 look hint, as authored
  hash: string; review: "approved"|"changed"|"new"|"n/a";
  status?: string;                  // module nodes: target module status; test nodes: result
  data?: Record<string, unknown>;   // kind-specific extras (requirement text, test info, work item incl. thread, artifact sha/role)
}
interface EdgeView { id: string; from: string; to: string; kind: string; label?: string }
```

### 5.1 Static package — `devkit site` (WAY-11, WI-0017)

`devkit site [<repo> | --all] [-o <dir>] [--template <index.html>]` writes a
self-contained copy of the hub that opens from disk with no server:
`<dir>/index.html` (the viewer's static template, built with `npm run
build:site` in `viewer` into `dist-site/`, with the model inlined as
`<script id="devkit-model" type="application/json">`, every `<` escaped) and
`<dir>/model.json`. Default `<dir>`: `<repo>/build/site`, or `build/site` for
the whole workspace; `--all` writes one per repo. A repo's package holds that
repo's modules under the workspace root, the work items that live in it or
touch it and their releases, and its feedback and diagnostics; a block that
drills into a module outside it keeps its text but loses the link. Approvals
and replies in a package stay local to the browser, as in any static viewer.
Regenerate it after a change (it is a snapshot).

### 5.2 Code in the module — `GET /api/file?module=<id>&path=<path>` (WI-0014)

Returns one artifact of a module, read-only: `{module, path, role, sha256,
size, language, text?, binary?, truncated?}`. `path` must be one of the module's
artifacts (§2) — the same list that is hashed — so nothing else in the tree can
be read: an unknown module or a path that is not an artifact is a 404, as is
a listed file that is gone; a file whose real path (every symlink resolved,
directories too) is outside the module's real dir, or that is not a regular
file, is a 403. At most 1 MB is read. A block's `source:` entry may end in `:<line>` or
`#L<line>`; that suffix is ignored here and used by the viewer to scroll. Text
is capped at 1 MB (`truncated`); a file with a NUL byte in its first 8 kB is
`binary` and has no `text`. The hub lists a module's artifacts and a block's
`source:` files; each opens in a highlighted read-only view. A static package
(§5.1) has no engine, so it shows the list only.

### 5.3 Editor in the hub — `tools/editor.sh`, `GET /api/editor` (WI-0015)

`tools/editor.sh` runs VS Code in the browser (openvscode-server) on the
whole workspace, bound to the private interface address only (port 4478), like the hub.
The container gets the workspace tree and nothing else (no SSH keys, no git
credentials, no docker socket); its connection token and VS Code state live in
the data dir outside the repo. `devkit serve --editor-url <url>
--editor-token-file <file>` (set by `web.sh` once the editor has a token) makes
`GET /api/editor` return `{configured: true, url, root, token?}` (else
`{configured: false}`); like every read it is given to the hub's own origin
only (§4.3). "Open in editor" on a module opens `?folder=<root>`; on a file it
adds `payload=[["openFile","vscode-remote://<host><root>/<path>"]]`.

## 6. Repos in this sample workspace

Three tiers (LAY-9), each a future repo:

| path | repo id | holds | what |
|---|---|---|---|
| `devkit/` | `devkit` | `foundation` (foundation layer), `engine`, `viewer` (platform layer), tools | The dev kit: philosophy as modules + JSON Schemas, TypeScript engine (core, CLI, HTTP API, MCP server), React canvas viewer |
| `core/` | `core` | `fw.*` (platform layer) | Common firmware: HAL interfaces, drivers, scheduler, host port |
| `projects/thermo-alarm/` | `thermo` | `thermo.*` (product layer) | Project: over-temperature alarm (SHT3x + RGB LED) |
| `work/` | — | — | director-level work items + releases, and the sample firmware's (§4.1) |
| `devkit/work/` | `devkit` | — | the dev kit's own work items, releases and version manifests (§4.1) |
| `core/work/`, `projects/thermo-alarm/work/` | `core`, `thermo` | — | version manifests (§1.1) |

Module id prefixes: `foundation.*`, `engine.*`, `viewer.*`, `fw.*`, `thermo.*`.
