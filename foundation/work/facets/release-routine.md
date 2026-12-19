# The release routine

From a locked scope to one report (TST-12). The routine never re-runs what its
verification key says is unchanged (MOD-8); it writes down why each env ran or
was skipped, so the report is the evidence.

<a id="start"></a>
## Release scope is locked

The release is `locked` or `in_progress` and its `scope_hash` still matches its
item list (WRK-4). A scope change is a blocker in the report.

<a id="discover"></a>
## Discover the modules

Every module of the release's repo (all modules for a workspace-level release),
plus any module in another repo that one of its items touches. Each module's
verify envs come from its `module.yaml`.

<a id="key"></a>
## Key and record check

The env's verification key is its closure plus its env identity (flags,
toolchain, image, board, firmware; SPEC §2.4). If the latest record passed with
the same key, the env is `verified`.

<a id="skip"></a>
## Skip — trust the record

The report lists the env as skipped, "key unchanged", with the record that
proves it (who, when, summary, key).

<a id="manual"></a>
## Manual env check

A `manual: true` env (on-target procedure, bench check) cannot be run by the
engine.

<a id="run"></a>
## Run the env

`devkit verify --all` runs every non-manual env whose key changed, has no
record or last failed, and says why ("closure changed", "image: … -> …").

<a id="attest"></a>
## A human attests

`devkit verify <module> --attest <env> --by <name> --result pass|fail` records
the manual result bound to the same key. The report names who attested.

<a id="types"></a>
## Test types in the report

Each module's test cases are counted by `kind` (unit, integration, contract,
formal, e2e…) and result, so the report shows what kind of proof stands behind
each module, not only that it passed.

<a id="approve"></a>
## A human approves the modules

Only a human approves (MOD-10, WAY-5). An unapproved module is a blocker.

<a id="report"></a>
## `devkit report <release>`

Writes `<work dir>/reports/<release>.md` and `.json` (in the repo the release
lives in): the release and its items, every module with its key, status and
approval, every env with its action (skip, run, attest) and evidence, totals,
and the blockers.

<a id="ready"></a>
## Release blocker check

Ready when every item is `done`, every module is `verified` and approved, and
the scope still matches (WRK-6). Otherwise fix what the report lists and run
the routine again: unchanged envs are skipped the second time.

<a id="release"></a>
## Mark it released and bump MINOR

Set the release to `released` and bump the repo's MINOR (VER-3):
`devkit version <repo> bump minor`. Commit the report with it.
