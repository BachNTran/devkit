# Notes — foundation, workspace root, work (content agent)

Ambiguities in SPEC.md and interpretations made while writing the foundation
layer. SPEC.md was not changed.

## Readings of the SPEC

1. **Facet file name vs id.** §3 says `facets/<id>.facet.yaml`; the workspace
   root facets are named `00-map.facet.yaml`, `01-how-it-works…`,
   `02-lifecycle…` (ids `map`, `how-it-works`, `lifecycle`) so that the
   §5 "authored first, file-name order" rule puts the map first. The engine
   must take the facet id from the `id:` field, not the file name. All
   foundation facets do follow `<id>.facet.yaml`.
2. **`facet: "#id"` is ambiguous.** "same module" could mean the module that
   contains the facet or the node's `module:`. Every facet reference here is
   written fully qualified (`foundation.module#trust`) to avoid depending on
   the answer. Suggest: `#id` = the node's `module` if set, else the
   containing module.
3. **Thread `open` flag.** SPEC shows `open: true` on an open question. Answered
   questions here carry `open: false` explicitly. Only WI-0005 and WI-0008 have
   open questions.
4. **Orchestrator answers.** WI-0003 has an `answer` from `orchestrator`, which
   is allowed by WRK-7 (it may answer only what a written standard already
   decides). The engine should not treat `answer` as human-only.
5. **C build file name.** SPEC §2 example lists `build: [CMakeLists.txt]`; the
   firmware agent's resolver (`fw.testkit/cmake/fw_modules.cmake`) uses a
   per-module `module.cmake` plus a `test/host/CMakeLists.txt` test project.
   `foundation.lang.c` codifies the firmware agent's actual approach.
6. **`foundation.module#shape`** uses SPEC's example paths for the SHT3x
   driver (`include/sht3x.h`, `src/sht3x.c`, `test/host/…`). If the real
   module differs, the real module is authoritative; the `Reference example` node
   drills to it.

## Claims in the content that the engine has to honour (or the content changes)

7. **Manual attestation CLI.** `foundation.testing` (TST-5) uses
   `devkit verify --env hw:devkit-a --attest pass --note "..."`. SPEC lists
   `verify` but no attestation syntax. Adjust TST-5 if the engine differs.
8. **Only humans approve.** `foundation.diagrams#review` says the MCP server has
   no approve tool and the write layer refuses approvals not from a human
   session (CLI/viewer). The engine must enforce at least the first part.
9. **`release` done-ness.** WRK-6 (released only when all items are done and
   touched modules verified + approved) is policy; SPEC §4 does not validate it.
   A warning-level diagnostic would make it visible.

## Open design questions (surfaced in facets, not resolved)

10. **Adding a verify env re-stales host records.** `verify` lives in
    `module.yaml`, which is hashed; adding `hw:carrier-b` changes the module
    hash and therefore invalidates the `host` record, though nothing the host
    tests touch changed. Shown in `foundation.module#portability` and in
    WI-0009. Options: exclude `verify` from the hash; or bind each record to
    a hash of (artifacts minus verify list) + that env's definition.
11. **Toolchain identity is not in the closure.** A compiler/flags/SDK upgrade
    marks nothing stale. Shown in `foundation.testing#no-retest` and
    `foundation.lang.c#build`. Option: a `toolchain` module (compiler version,
    flags, linker script) that every C module implicitly requires.
12. **Environment drift** (bench supply, sensor batch) is invisible to any hash;
    the content recommends periodic on-target sanity as planned work items.
