# Notes — engine

Choices the engine makes where SPEC.md is ambiguous or silent. SPEC.md was not changed.

## Readings of the SPEC

1. **Closure line format.** `closure = "sha256:" + sha256(lines)`, where the lines are the module's own
   `hash` followed by each dependency's `closure`, sorted by dependency module id. Every line ends
   with `\n`, including the last one. Dependencies come from `requires` and `implements`; they are
   deduplicated, self-references and unknown modules are skipped.
2. **Cycles.** When a dependency would close a cycle, the engine reports `closure-cycle` (error) and
   leaves that one dependency out of the closure. The rest of the closure is still computed.
3. **Node hash.** `sha256(canonicalJson([fields, edges]))` cut to the first 16 hex characters.
   `fields` = `{kind,label,detail,module,facet,source,group}` as authored: undefined fields are
   dropped and `facet` is the raw string, not the resolved one. `edges` = outgoing `[to, kind, label ?? ""]`,
   sorted. Canonical JSON sorts keys and has no whitespace. Approvals store the 16-hex value with no `sha256:` prefix.
4. **`facet: "#id"`** means the module that owns the facet file. `"mod#id"` is explicit. A bare
   `"id"` means the node's `module` if it has one, otherwise the owning module. (NOTES-foundation
   item 2 suggests a different reading for `#id`. All foundation references are fully qualified, so
   nothing is affected today.) If a node has `facet` but no `module`, the engine fills `module` from
   the facet target when that target is another module.
5. **Facet file names.** A file is `<id>.facet.yaml`, optionally with a numeric ordering prefix
   (`00-map.facet.yaml` for id `map`). The id comes from the `id:` field. Any other mismatch gets a
   `facet-id-mismatch` warning.
6. **Artifacts.** A file matched by several roles keeps the first role in manifest order, and
   `module.yaml` is always role `manifest`. A manifest with no `artifacts` key hashes `**/*` in its
   directory (safe default). Globs containing `..` or absolute paths are ignored
   (`artifact-outside-module`, warn). A literal path that does not exist gives `artifact-missing`
   (warn). A glob that matches nothing gives `artifact-no-match` (info). Exclusions use basename
   matching anywhere in the tree (`**/traveler.json`, `**/build/**`, ...). Dotfiles are included.
7. **Discovery.** The engine skips dot-directories, `node_modules/`, `build/` and `dist/`, and any
   sub-directory that has its own `devkit.workspace.yaml`, so nested workspaces such as test fixtures
   are opaque. Requirements and test plans are read from the `requirements` / `testplan` role globs,
   or from `requirements.yaml` / `testplan.yaml` when the role is not declared.
8. **Latest traveler record** = the last record for that env in file order. The engine only appends.
9. **Test result with a record that has no `cases`** (for example a manual attestation): the
   record's overall result applies to every test case of that env, still checked against the closure.
10. **Root module `workspace`.** Its artifacts are `devkit.workspace.yaml` (role `manifest`) plus the
    root `facets/*`. It has no lock, traveler or verify envs, so its status is `none`. Approving it is refused.
11. **Lock check.** Both `hash` and `closure` are compared. So a change in a dependency makes the
    dependants' locks `lock-out-of-date` too, because the closure they record is now stale.
    `devkit lock --all` fixes it.
12. **Open questions** = thread entries with `kind: question` and `open !== false`.
    `kind: answer` closes the question at index `answers`, or else the latest open question. The
    `answers` index is stored on the answer entry. Any `from` may answer (agrees with NOTES-foundation item 4).
13. **Diagnostics** keep exactly the SPEC §5 fields. The file path is written at the start of
    `message`. They are sorted errors → warnings → info, then by module, code and message.
14. **Edge ids.** An authored edge keeps its `id` if it has one, otherwise it gets `e<n>` in file
    order. Derived edge ids are `<from>><to>:<kind>`. Duplicate derived edges are merged, and their labels joined with `, `.
15. **Derived overview of a composite module** also aggregates wiring from inside each child's subtree.
    For example, the workspace overview shows `thermo-alarm uses fw-platform` when any module under the
    product requires an interface that a platform module provides.
16. **Derived requirements facet** also traces *down*: requirements in other modules whose `parent`
    is one of this module's requirements appear with `module` set and the tag `external`.

## Extra diagnostics (beyond the list in the brief)

`parse`, `read`, `workspace`, `repo-missing-module`, `duplicate-interface-id`, `duplicate-requirement-id`,
`duplicate-test-id`, `duplicate-facet-id`, `duplicate-node-id`, `facet-id-mismatch`, `unknown-node-kind` (warn),
`unknown-edge-kind` (warn), `custom-viewpoint` (info), `unknown-default-facet` (warn), `artifact-*`,
`work-unknown-release`, `release-unknown-item`, `release-item-mismatch` (warn), `work-file-name` (warn),
`duplicate-work-item-id`, `duplicate-release-id`, `release-items-not-done` (warn, NOTES-foundation item 9).

## CLI

- Attestation has two equivalent forms:
  `devkit verify <module> --attest <env> --by <name> --result pass|fail [--summary ".."]` and the form that
  `foundation.testing` TST-5 uses, `devkit verify <module> --env <env> --attest pass|fail --by <name> [--note ".."]`.
  Both still need the module id and `--by`. **TST-5 should add `<module>` and `--by human:<name>`.**
- `approve` takes the node scope as `--node <facetId>#<nodeId>`. The HTTP and MCP `scope` field also
  accepts `facet:<facetId>#<nodeId>`, `module` and `all-nodes`. A new approval replaces an older one with the same scope.
- `verify` hashes the closure *before* running the command. Output under `build/` does not change
  any hash, because it is excluded.

## MCP approval guard

`devkit_approve` refuses unless `by` starts with `human:`. This is a convention, not authentication:
an agent could still type `human:x`. Real enforcement would need a signed identity, or approvals
limited to the CLI and viewer. The tool description tells agents they may not approve.

## Engine's own modules (self-description)

`engine` (repo), `engine.core` = `src/core/`, `engine.write` = `src/write/`, `engine.cli` = `src/cli/`,
`engine.api` = `src/server/`, `engine.mcp` = `src/mcp/`, `engine.schemas` = `schemas/` (bundled copy),
`engine.fixtures` = `test/` (the mini fixture and helpers).

- **Tests sit inside each module** (`src/<m>/test/*.test.ts`), not in one top-level `test/`. This
  puts the tests in the module hash, so editing a test makes that module's `host` env stale. A
  shared `test/` folder would sit outside every module's hash and would break the no-retest rule.
  `test/` keeps the fixture and helpers, and it is a module (`engine.fixtures`) that the others
  `require` (test-time). Changing the fixture therefore stales every dependant.
- Each verify env runs `node ../../scripts/devkit-tc.mjs .`, which runs vitest and maps
  tests named `ENG-TC-nnn ...` to `DEVKIT-TC` lines.

## Problems seen in other parts' content (not fixed here)

Seen with `devkit validate --root .` at the end of the engine work. These
are mostly caused by content still in progress:

- `core/`, `projects/thermo-alarm/` and `viewer/` have no `module.yaml` yet
  (`repo-missing-module`). That leaves 16 `work-unknown-module` errors in `work/items/*` and about
  30 `unresolved-drill-target` errors in foundation and root facets, all pointing at `fw.*`,
  `thermo.*` and `viewer` ids. These should disappear once those repos land with the same ids.
- The foundation modules have no `module.lock.json` (`lock-missing`, info). Run `devkit lock <id>` for each.

## Open issues / ideas

- NOTES-foundation item 10 (adding a verify env re-stales the other envs) and item 11 (toolchain not in
  the closure) are real. A per-env binding hash would fix item 10: artifacts minus the `verify` list,
  plus that env's definition. Not done, because it would change the SPEC §2.4 rule.
- Derived facets have no layout files. Only authored facets load `<id>.layout.json`.
- `PUT /api/modules/:id/facets/:facetId` also accepts `layout` in the body and writes
  `<id>.layout.json` next to the facet file (handy for the viewer's drag-to-place).
