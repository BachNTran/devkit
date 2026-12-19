# How larger teams keep design, docs and code in step

Research for WI-0016, 2026-12-18. Dev Kit already covers most of this by content hash: closure hashes give
safe test selection and caching (MOD-8, TST-6), and per-module approval replaces most review routing (REV-1).
The real gaps are five: verify records do not say which toolchain or board produced them, fakes are not
checked against the contract, a block whose source changed is not flagged, decisions have no lasting home, and
a work item does not list the modules it will affect before work starts. Proposed rule changes are at the end.
Background facts not re-checked on the web are marked (unverified). This note does not repeat
`prior-art.md` (C4, Backstage, Bazel and in-toto as tools are covered there). It covers them as *practices*.

## 1. The practices at a glance

| practice | problem it solves | Dev Kit already has | adopt / change |
|---|---|---|---|
| C4 model | one diagram tries to answer every question | drill-down (DIA-4), ten viewpoints (DIA-8), layers and tiers (LAY-9, LAY-10) | name the drill levels after C4. No new mechanism needed |
| ADRs | nobody remembers why something was decided | `decision` thread entries (WRK-8), superseded rules (WAY-13), rules with the owner's words (WAY-12) | a durable decision record per module, hashed with it |
| RFC / design-doc review | big changes start in code before anyone agrees on the design | LAY-4 (interface changes get their own item), approval of blocks (DIA-5) | a design note approved *before* building, for interface and cross-repo items |
| catalog + docs beside code (Backstage, TechDocs) | "who owns this, what does it provide, where are its docs" | `module.yaml` with `provides`/`requires`/`owner` (MOD-2, MOD-4), README per module (DOC-2), hub (WAY-11) | make `owner` mandatory. The manifest already *is* the catalog |
| code owners | changes reach the wrong reviewer, or none | one human approves module hashes (REV-1, MOD-10) | route approvals by `owner` once there is more than one human |
| docs-as-code | docs drift from code | DOC-1, DOC-6, DOC-7, DOC-9, DIA-7 | check docs mechanically: dead `doc:` anchors, unknown or superseded rule ids, missing `source:` paths |
| test pyramid | slow, flaky end-to-end tests dominate | TST-1 (lowest level that proves it), three levels, few e2e tests (TST-9) | show cases per level per module. Keep it as an observation, not a quota |
| contract testing (Pact) | fakes and consumers drift from the real provider | contract tests in the interface module (LAY-4), fakes ship with the interface (MOD-5) | the fake must pass the same contract suite as every real implementation |
| test impact analysis | the whole suite runs on every change | closure-hash selection (MOD-8, TST-6, REV-4) | keep static, safe selection for "verified". Predictive selection may only order runs or pre-screen |
| hash-keyed caching (Bazel, Nix) | rebuilding and re-testing unchanged things | closure hash, traveler records (MOD-3, MOD-7, MOD-8) | add env identity (container image, toolchain, board) to the record key |
| V-model | tests at the wrong level, or design levels with no matching tests | three levels (TST-1), requirements traced to a parent (MOD-4) | map each requirement level to the test level that verifies it |
| DO-178C / ISO 26262 | proving that a change was analysed and the right things re-verified | closure hash as the impact boundary, test plan gaps (MOD-6), human approval (MOD-10) | impact set in the work item before work starts. Bidirectional trace (no untraced code or test) |

## 2. Design and docs

### C4 model
- **Problem.** One big diagram cannot answer every question. C4 uses fixed zoom levels: system context, container,
  component and code. Code is optional, and most teams need only the first two. C4 does not prescribe a notation
  or a tool. [c4model.com](https://c4model.com/diagrams), [Wikipedia](https://en.wikipedia.org/wiki/C4_model)
- **Dev Kit has.** Drill-down (DIA-4), viewpoints (DIA-8), modules nested in layers and tiers (LAY-9). Derived
  facets cover the code level (DIA-2).
- **Adopt.** Use the C4 words as the names of the drill levels: context = workspace and tiers,
  container = repo or product image, component = module, code = derived anatomy. This costs one table in
  `diagrams/` and makes the hub legible to people who already know C4. No engine change.

### Architecture decision records (ADRs)
- **Problem.** The reasoning behind a design disappears when the people or the session that made it are gone.
  Nygard (2011) proposed short markdown records kept in the repo: context, decision, consequences, status.
  The status is proposed, accepted, deprecated or superseded. An accepted ADR is never edited. A new ADR
  supersedes it and links back, and old ADRs are kept.
  [Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions),
  [Fowler](https://www.martinfowler.com/bliki/ArchitectureDecisionRecord.html),
  [GDS Way](https://gds-way.digital.cabinet-office.gov.uk/standards/architecture-decisions.html)
- **Dev Kit has.** WRK-8 `decision` entries, but they live in an item thread, and the item is closed once it is
  done. WAY-12 and WAY-13 cover the same lifecycle (record, supersede, never change silently), but only for
  foundation rules.
- **Adopt.** A module-level decision record (`decisions/NNNN-<slug>.md`, Nygard fields), listed under
  `artifacts.docs` so it is hashed and approved like any doc. A thread `decision` that changes a module's design
  links to the record. Rules stay in the foundation, and decisions about one module stay in that module (DOC-2).

### RFC / design-doc review
- **Problem.** For a big change, agreement on the design should come before the code. In the Rust RFC process,
  an RFC is opened as a pull request and reviewed by the relevant subteam. A final comment period follows (about
  10 days), and implementation starts only once the RFC is accepted ("active").
  [Rust RFC book](https://rust-lang.github.io/rfcs/0002-rfc-process.html). Python PEPs and Google design docs
  follow the same shape (unverified, not re-checked).
- **Dev Kit has.** LAY-4 says an interface change gets its own item. Approval is per block (DIA-5), and
  architects work before builders (WAY-10). But no rule says the design must be approved *before* the build.
- **Adopt.** For items that change an interface module, or that touch more than one repo (WRK-10), the item
  starts with a design note: problem, options, choice, impact set. The owner approves it before any builder
  starts. With one human there is no comment period: the open `question` in the thread (WRK-8) serves as one.

### Software catalog with docs beside code (Backstage, TechDocs)
- **Problem.** In a large organisation nobody knows what exists, who owns it, or where its docs are. In Backstage,
  each repo carries `catalog-info.yaml`. TechDocs builds MkDocs sites from markdown in that repo, found through
  the `backstage.io/techdocs-ref: dir:.` annotation, so the docs live beside the code.
  [Backstage TechDocs](https://backstage.io/docs/features/techdocs/creating-and-publishing)
- **Dev Kit has.** All of it, more strictly: `module.yaml` is the descriptor (MOD-2), `provides`/`requires`
  are the typed relations (LAY-3), README per module (DOC-2), the hub renders them (WAY-11, DOC-9). The schema
  has an optional `owner` field (`foundation/schemas/module.schema.json`).
- **Adopt.** Make `owner` required, because ownership is the part of a catalog that matters once a team grows.
  Nothing else to borrow. Do not add a second descriptor file.

### Code owners
- **Problem.** The right reviewer has to see each change. On GitHub, `CODEOWNERS` maps paths to owners, and
  branch protection can require "review from Code Owners". The approval of any one listed owner is enough.
  [GitHub docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
- **Dev Kit has.** Review is per module, not per diff (REV-1, REV-2). Only a human approves (MOD-10).
- **Adopt.** When there is more than one human, the hub routes a `changed` module to the module's `owner`.
  An approval from anyone else is recorded but does not count. Map by module, not by path glob: the module
  boundary is already the ownership boundary.

### Docs-as-code
- **Problem.** Docs rot because nothing checks them. The fix is to treat docs like code: in the repo, reviewed
  with the change, built and linted in CI (the general practice; TechDocs is one instance).
- **Dev Kit has.** Markdown in the repo (DOC-1), one home per fact (DOC-2), "a doc that no longer matches is a
  bug" (DOC-6), block text in markdown (DOC-7), `source:` on blocks (DIA-7). DIA-7 only says to *review* when the
  source changes. Nothing flags that the source changed.
- **Adopt.** Two mechanical checks:
  1. **Doc lint.** `devkit lock` reports as diagnostics any `doc:` anchor that does not resolve, any cited rule
     id that does not exist or is superseded, and any `source:` path that is missing.
  2. **Source-bound review state.** An authored block's review hash includes the sha256 of the files in its
     `source:`. When the code under a block changes, the block shows `changed`, so a design that is out of step
     with the code becomes visible. This puts DIA-7 into the engine.

## 3. Testing that stays cheap

### Test pyramid
- **Problem.** If most checks are end-to-end, each change gets slower and flakier as the system grows. The
  pyramid says many fast unit tests, fewer integration tests, very few end-to-end tests (Cohn; Fowler's
  "Practical Test Pyramid", unverified, not re-checked).
- **Dev Kit has.** TST-1 (lowest level that proves it), TST-9 (few e2e tests, at the composition root), TST-10
  (test the layer that changed).
- **Adopt.** The tests facet shows the case count per level for each module and repo, so an inverted pyramid can
  be seen. Do not set a ratio: TST-1 already decides the level case by case.

### Contract testing (Pact)
- **Problem.** Consumers test against mocks, and the mocks drift from what the provider really does. With Pact,
  the consumer's tests record a contract, and the provider's CI replays it. `can-i-deploy` then asks the broker
  whether this version has passing verifications against its counterparts in the target environment.
  [Pact can-i-deploy](https://docs.pact.io/can_i_deploy), [Pact Broker](https://docs.pact.io/pact_broker)
- **Dev Kit has.** The interface module owns the ICD, the fake and contract tests every implementation must pass
  (LAY-4, MOD-5). Consumers test against the fake (TST-8, TST-10). This is provider-defined contract testing.
  Pact's consumer-driven variant is not needed because one workspace holds both sides.
- **Gap.** Nothing says the **fake** passes the contract suite. A fake that drifts from the real driver makes
  every consumer test a false pass, which is exactly the drift Pact exists to prevent.
- **Adopt.**
  1. The contract suite runs against the fake too, as a case in the interface module's own `host` env.
  2. Optionally, later: consumers declare which interface operations they use, so changing one operation makes
     only its users stale instead of every dependant (it narrows the LAY-4 O(N) case). This needs
     operation-level hashing, so it is a design item, not a rule yet.
  3. `can-i-deploy` is the same as WRK-6 ("released only when every touched module is verified and approved").
     No change.

### Test impact analysis (TIA)
- **Problem.** Choosing which tests a change needs. There are two families:
  - **Static or dependency-based**: re-run whatever depends on what changed. It is safe as long as the dependency
    graph is complete.
  - **Predictive (ML)**: Meta reports catching over 99.9% of faulty changes, and more than 95% of individual
    test failures, while halving test infrastructure cost (the blog says "a third of all tests").
    [Machalica et al., arXiv 1810.05286](https://arxiv.org/abs/1810.05286),
    [Meta engineering](https://engineering.fb.com/2018/11/21/developer-tools/predictive-test-selection/)
  - DO-178C does not name regression testing as such, but vendors use TIA to scope re-verification
    ([Parasoft](https://parasoft.com/learning-center/do-178c/regression-testing), vendor source).
- **Dev Kit has.** Static selection at module granularity: closure hash (MOD-8, TST-6, REV-4). It is coarser
  than per-test TIA, but it is safe and needs no coverage data.
- **Adopt.** Keep the closure hash as the *only* thing that can make an env `verified`. Predictive selection may
  order the runs (likely failures first) or give fast early feedback, but it never writes a passing record. A
  99.9% catch rate is fine for trunk velocity at Meta. It is not fine for a record that claims "verified".

### Hash-keyed build and test caching (Bazel, Nix)
- **Problem.** Not redoing work whose inputs have not changed. Bazel caches passing test results by default. The
  cache key covers the test binary, its runfiles, the flags and the test environment, and tests tagged `external`
  are not cached (secondary source, not checked against Bazel's reference docs).
  [Bazel flags](https://bazel.build/reference/flag-cheatsheet), [VirtusLab Bazel book](https://bazel.virtuslab.com/book/1~2~1/).
  Nix hashes the whole build closure, toolchain included (unverified).
- **Dev Kit has.** File hashes, module hash and closure hash (MOD-3, SPEC §2.3). A record stands while the
  closure matches (MOD-8, SPEC §2.4).
- **Gap.** The record key is only `closure`. SPEC §2.4 records have no field for the toolchain, the container
  image (`dev.sh`), the compiler version or the board serial and fixture. Bazel's key includes the environment.
  Dev Kit's does not, so a toolchain bump never makes a record stale. `prior-art.md` §5 already named this as
  "cache false hits".
- **Adopt.**
  1. Each verify env declares an identity: the container image digest and the toolchain version for host envs,
     plus the board id and the firmware build for `hw:*` envs. The record stores it, and the env is `stale` when
     the identity changes. This makes TST-4 mechanical.
  2. Envs that cannot be hermetic (hardware, manual per TST-5) may declare `expires` (for example: re-attest
     at each release). This is the same idea as Bazel's `external` tag.

### V-model test levels
- **Problem.** Every design level needs a matching test level, so that requirements, architecture and detailed
  design are each verified by something. The left side of the V (requirements, then architecture, then module
  design) is mirrored by the right side (system test, integration test, unit test). The pairing is standard
  (ISO 26262-6 follows it, unverified for exact clause numbers).
- **Dev Kit has.** Requirements traced to a parent (MOD-4), three test levels (TST-1), and gaps shown on the
  requirements facet (MOD-6).
- **Adopt.** One table in `testing/`: product and system requirements (composition root) are verified at level 2
  or 3, module requirements at level 1, and interface contracts by the contract suite. A product requirement
  verified only by a module's level-1 cases is flagged as a gap: children's tests do not prove their parent.

## 4. Safety-critical practice: traceability and re-verifying changed units

| | DO-178C (airborne) | ISO 26262 (automotive) | Dev Kit equivalent |
|---|---|---|---|
| trace | trace data between requirements, code and tests, in both directions. No untraced code (section numbers unverified) | traceability between work products is required (Part 8). Exact normative text is paywalled, not verified | MOD-4, MOD-6, derived requirements facet (one direction only) |
| change process | change control and change review (§7.2.4–7.2.5 per secondary source). FAA AC 00-69 describes a software change impact analysis that names the activities each affected item needs | Part 8 clause 8: plan, change request, impact analysis, evaluation, implement and document (8.4.1–8.4.5, per the ISO TOC) | WRK-1 item, `touches`, closure hash, WRK-4 lock |
| re-verification | redo the verification the change affects. Level A needs MC/DC coverage. Tools that replace a verification step need qualification (DO-330) | impact analysis at element level when an element is modified or reused | MOD-8 / TST-6: stale closure, re-run. Not re-run otherwise |
| independence | at higher levels, verification is done by someone other than the author (unverified detail) | confirmation measures scale with ASIL (unverified detail) | MOD-10 / DIA-6 / WAY-5: only a human approves |

Sources: [FAA AC 00-69](https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_00-69.pdf),
[FAA AC 20-115D](https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_20-115D.pdf),
[ISO 26262-8 TOC (DIN)](https://www.din.de/de/mitwirken/normenausschuesse/naautomobil/veroeffentlichungen/wdc-beuth:din21:300423989/toc-3032793/download),
[ISO 26262-8 sample](https://cdn.standards.iteh.ai/samples/68390/8b6b8ddbf06b436e8ac60f72f63c17d9/ISO-26262-8-2018.pdf),
[Jama on DO-178C](https://www.jamasoftware.com/requirements-management-guide/aerospace-and-defense/do-178c/).

- **What Dev Kit gets right.** The closure hash *is* a mechanical change impact analysis at module level, and the
  traveler is the verification record bound to it. Both industries do this by hand with spreadsheets and review
  meetings.
- **Gap 1: no impact analysis before the change.** Both standards analyse the impact *before* implementing.
  Dev Kit only finds out afterwards, from the hashes. Fix: when an item moves to `in_progress`, the engine writes
  its **impact set** into the item: the `touches` modules plus every module whose closure contains them. At
  `review`, a module that changed outside the predicted set is flagged. Prediction against outcome is a cheap,
  strong check on agents.
- **Gap 2: trace runs one way.** MOD-6 flags requirements with no test. The reverse is not flagged: a test case
  that verifies no requirement, or a source file that no requirement or block points at. DO-178C treats untraced
  code as a defect (unverified section). Fix: show both directions as gaps on the requirements facet.
- **Gap 3: tool qualification.** The engine decides "verified" without anyone re-reading. In DO-178C terms, it
  is a verification tool whose output is not checked by hand, so it would need qualification under DO-330. Out
  of scope for Dev Kit now. Noted so that nobody claims certification credit.

## 5. Proposed rule changes

For the owner to accept or reject. Each is one work item when accepted (WAY-12, WAY-13). Ranked by value.

1. **MOD-8 (edit)**: a record stands only while both the closure and the env identity match (container image
   digest and toolchain version; board id and firmware build for `hw:*`). Otherwise the env is `stale`.
   SPEC §2.4 gains an `env_id` field.
2. **TST-11 (new)**: an interface's contract suite runs against every implementation *and against its own
   fake*. A fake that fails the contract is a defect in the interface module.
3. **DIA-5 (edit)**: an authored block's review hash includes the sha256 of its `source:` files, so the block
   shows `changed` when the code under it changes (DIA-7 becomes mechanical).
4. **WRK-13 (new)**: when an item starts, the engine writes its impact set (the touched modules plus every
   module whose closure includes them) into the item. At review, changes outside that set are flagged.
5. **DOC-11 (new)**: a decision about one module's design is recorded in that module as
   `decisions/NNNN-<slug>.md` (context, decision, consequences, status). Accepted records are never edited, only
   superseded. A thread `decision` that changes the design links to the record.
6. **WRK-14 (new)**: an item that changes an interface module or spans repos starts with a design note
   (problem, options, choice, impact set). The owner approves it before a builder starts.
7. **DOC-12 (new)**: `devkit lock` reports dead `doc:` anchors, unknown or superseded rule ids cited in docs,
   and missing `source:` paths, as diagnostics.
8. **MOD-6 (edit)**: trace gaps are shown in both directions: requirements with no case, *and* cases or source
   files that trace to no requirement.
9. **TST-12 (new)**: only a closure-plus-identity match makes an env `verified`. Predictive or ML test
   selection may order runs or give early feedback, but never writes a passing record.
10. **TST-13 (new)**: a non-hermetic env (hardware, manual) may declare `expires` (for example `release`), after
    which its record is `stale` even if nothing changed.
11. **TST-1 (edit)**: each requirement is verified at the test level that matches its design level: system and
    product requirements at the composition root (level 2/3), module requirements at level 1, interface
    contracts by the contract suite.
12. **MOD-13 (new)**: `owner` is required in `module.yaml`. REV-1 approvals of a `changed` module are routed
    to its owner, and an approval by anyone else does not count.
13. **DIA-14 (new)**: drill levels carry the C4 names (context = workspace/tiers, container = repo/image,
    component = module, code = derived anatomy). The landing view shows only context and container.
14. **TST-9 (edit)**: replace "researched in WI-0016" with a citation of TST-11..13 and this note.
