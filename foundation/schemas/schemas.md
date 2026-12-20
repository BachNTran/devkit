# File formats

Every Dev Kit file is plain text beside the code (principle 9). This module
holds a JSON Schema (draft 2020-12) for each file type; the engine validates
every file against them on load. The normative description is
[`SPEC.md`](../../SPEC.md) at the workspace root — if this table and the spec
disagree, the spec wins and this table is a bug.

## Formats

| file | schema | written by | read by | SPEC |
|---|---|---|---|---|
| `devkit.workspace.yaml` (root) | `workspace.schema.json` | human | engine | §1 |
| `<module>/module.yaml` | `module.schema.json` | human or agent | engine, CMake resolver (`id:` line only) | §2 |
| `requirements.yaml` | `requirements.schema.json` | human or agent | engine → requirements facet | §2.1 |
| `testplan.yaml` | `testplan.schema.json` | human or agent | engine → tests facet, verify | §2.2 |
| `facets/<id>.facet.yaml` | `facet.schema.json` | human or agent (MCP upsert) | engine → viewer, agents | §3 |
| `facets/<id>.layout.json` | `layout.schema.json` | viewer (positions only) | viewer | §3 |
| `module.lock.json` | `lock.schema.json` | engine (`devkit lock`) | engine, reviewers | §2.3 |
| `traveler.json` | `traveler.schema.json` | engine (`devkit verify`; approvals from the hub, SPEC §4.10) | engine → status, review state | §2.4 |
| `<module>/feedback.yaml` | `feedback.schema.json` | viewer, agents (resolve) | engine → viewer, agents | §2.5 |
| `facets/<id>.draft.yaml` | `draft.schema.json` | viewer (canvas edits) | agents, who formalize it | §3.2 |
| `facets/<id>.md` | — (markdown) | human or agent | engine → block text (`doc:`) | §3 |
| `work/items/WI-*.yaml` (workspace or repo, §4.1) | `workitem.schema.json` | human, orchestrator (threads) | engine → work facet, agents | §4 |
| `work/releases/R-*.yaml` | `release.schema.json` | human (lock is a human decision) | engine → scope check | §4 |
| `work/versions/<x.y.z>.json` (per repo) | `version.schema.json` | engine (`devkit version`) | engine → repo versions in the model | §1.1 |
| `.devkit/records/inbox/IN-*.yaml` (+ images) | `inbox.schema.json` | hub (owner's note) | director (MCP), who files work items | §4.2 |
| `<foundation>/settings.yaml` (rule setting defaults) | `settings.schema.json` | dev kit maintainer | engine → each module's `settings` | §2.7 |

## Rules

**FMT-1 — Authored files are YAML, generated files are JSON.** A human or an
agent writes YAML; only tools write JSON (the engine its lock and traveler,
the viewer its layout positions). That split makes it obvious which files not
to edit by hand.

**FMT-2 — Top-level files carry a format number.** The workspace file,
`module.yaml`, facets, the lock and the traveler start with `facet: 1`.
Requirements, test plans, layouts and work files are read in the context of a
file that already declares it. A future format change bumps the number; the
engine refuses numbers it does not know.

**FMT-3 — Generated files are committed.** `module.lock.json` and
`traveler.json` go into git with the code. They are the module's identity and
its verification history; a fresh clone must show the same status as the
machine that ran the tests.

**FMT-4 — Layout is never hashed.** `*.layout.json` holds canvas positions
only. Moving a block is not a change to review.

**FMT-5 — Unknown fields are errors.** The schemas are closed
(`additionalProperties: false`) for manifests, facets, locks and travelers. A
typo like `requries:` must fail loudly, not silently drop a dependency. Notes
for humans go in `description`, `detail` or the module doc.

**FMT-6 — Ids are stable.** Module ids (`fw.drv.sht3x`), facet ids, node ids,
requirement ids and test-case ids are referenced from other files and from
approvals. Renaming one is a change with consequences — approvals bound to
the old id are lost — and belongs in its own work item.

**FMT-7 — Tooling independence of source code.** No compiler,
CMake target or test may read a Dev Kit file other than the `id:` line of
`module.yaml` used by the module resolver.

## Facets

- `formats` — each file type as a block, grouped by who writes it.
