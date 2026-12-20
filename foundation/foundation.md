# Software engineering foundation

Part of the dev kit (`devkit/`); the module id stays `foundation`. It holds no product code: it is
the rules and the way of working that apply to any module in any core or project, written as
modules so they can be read, linked, hashed and approved like anything else. Each child directory is
one standard: a doc named after it (`<standard>.md`, DOC-12) with numbered rules and `facets/` that
show the rule as a flow on the canvas. How the engine and viewer apply these rules is in
[Engine architecture](../docs/architecture/architecture.md).

## Standards by topic

| topic | standards |
|---|---|
| Any module | [module](module/module.md) (MOD), [layers](layers/layers.md) (LAY), [C rules](lang-c/c.md) (C) |
| Artifacts | [file formats](schemas/schemas.md), [facets](diagrams/diagrams.md) (DIA), [docs](docs/docs.md) (DOC) |
| Testing | [testing levels](testing/testing.md) (TST) |
| Reviews | [reviewing modules](review/review.md) (REV) |
| Releases | [planned work and releases](work/work.md) (WRK), [version numbers](versions/versions.md) (VER) |
| Way of working | [working here](working/working.md) (WAY) |

![Three tiers, each its own repository](layers/tiers.svg)

## The principles

1. **Everything is a module.** A module is an enclosed group of something —
   workspace, repo, subsystem, driver, interface, doc set, standard. It is a
   directory with a `module.yaml`. → [`module/`](module/module.md)
2. **Three layers, three tiers.** Foundation (how we build), platform
   (reusable pieces, no mission), product (the mission and its composition
   root); dependencies only point down. Repos come in three tiers: the dev kit,
   cores, projects (LAY-9). → [`layers/`](layers/layers.md)
3. **Dependencies are interfaces, injected by the composer.** A module never
   reaches for a concrete peer; the product passes concrete objects in.
   → [`layers/`](layers/layers.md)
4. **Tests live inside the module**, at every level the module needs, each
   level a `verify` environment. → [`testing/`](testing/testing.md)
5. **Trust is content-addressed.** Verification is bound to the closure hash.
   Unchanged means still verified; changed means stale.
   → [`module/`](module/module.md)
6. **Diagrams are a semantic model.** Authored facets carry intent; derived
   facets carry machine truth. Every authored block is hashed and approved by a
   human. → [`diagrams/`](diagrams/diagrams.md)
7. **Many facets, one module.** Ten standard viewpoints, one source of truth.
   → [`diagrams/`](diagrams/diagrams.md)
8. **Planned work.** Work items in locked releases, one thread per item.
   → [`work/`](work/work.md)
9. **Plain files first.** Without the engine a repo is still a normal repo.
   → [`schemas/`](schemas/schemas.md)

10. **Docs are markdown at the right scope, diagram first.** One doc per
    scope, rules cited by id, a draw.io-style SVG near the top.
    → [`docs/`](docs/docs.md)
11. **Instructions are written down here.** What the owner says about how to
    work becomes a numbered rule in the right standard, not agent memory.
    → [`working/`](working/working.md)

12. **Versions are three u16 numbers.** Patch on every change, minor at a
    good checkpoint, major for a breaking change; modules stay hashed.
    → [`versions/`](versions/versions.md)

13. **Review modules, not pull requests.** A human approves a module's hash
    once; agents handle pull requests; cost grows with what changed.
    → [`review/`](review/review.md)

Language-specific rules: [`lang-c/`](lang-c/c.md).

## Using this layer

- When you write a module, its doc and manifest must not contradict a rule
  here. If a rule is wrong, change the rule here (in a work item) — do not
  quietly diverge in one module.
- A rule change changes this module's hash. Standards have no `verify` envs,
  so nothing goes stale automatically; reviewers re-read the changed blocks
  marked `changed` on the canvas and approve them.
- Rules are numbered per standard (`MOD-3`, `LAY-2`, `TST-4`, ...) so reviews,
  work items and agent prompts can cite them.
