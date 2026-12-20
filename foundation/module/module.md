# Module development philosophy

A **module** is an enclosed group of something with a boundary you can name:
a repo, a subsystem, a driver, an interface, a doc set, a standard. In the file
system it is a directory containing `module.yaml`. Modules nest by directory;
a child's files belong to the child, not the parent.

## Rules

**MOD-1 — One directory, everything inside.** A module directory holds all of
it: manifest, public interface, source, requirements, test plan, tests, fakes,
docs and facets. If you need a file from somewhere else to understand or test
the module, either it is a required interface module or the boundary is wrong.

**MOD-2 — The manifest lists every file by role.** `module.yaml` declares
`artifacts` as role → globs (`source`, `include`, `requirements`, `testplan`,
`tests`, `fakes`, `build`, `docs`, `facets`). A file not matched by any glob is
not part of the module and is not hashed — the engine warns about it.

**MOD-3 — Identity is content, not a version number.** The engine writes
`module.lock.json`: every artifact file with its sha256, the module `hash` over
all of them, and the `closure` hash over the module plus every module it
requires. Two copies with the same hash are the same module. There is no
`version:` field to forget to bump.

**MOD-4 — Requirements first, then the interface.** Write
`requirements.yaml` (what the module shall do, traced to a parent requirement
when one exists) before code. Then define what the module offers (`provides`,
with a header) and what it needs (`requires`, always an interface, never a
concrete module).

**MOD-5 — Fakes ship with the interface.** Whoever defines an interface also
provides a fake for it (a recording, scriptable stand-in), so every consumer
can be tested on the host from day one.

**MOD-6 — Test plan before tests.** `testplan.yaml` names each test case, the
env it runs in, the file/function that implements it, and the requirements it
verifies. A requirement with no verifying case is a visible gap on the
requirements facet.

**MOD-7 — Verify, then lock, then record.** `devkit verify` runs every verify
env, parses `DEVKIT-TC <ID> PASS|FAIL` lines, and writes a record to
`traveler.json` bound to the current closure hash. Hardware envs that cannot be
automated are attested manually against a written procedure — and say so.

**MOD-8 — Re-test only what its verification key says changed.** A test env
stays verified while its key is unchanged. The key is the closure hash (the
module's sources, tests and build files, plus the interfaces it requires) and
the env identity: build flags and configuration, toolchain and container image,
and for hardware the board and its firmware. If any of these changes, the env is
`stale` until re-run; otherwise it is never re-run "to be sure". A regression
run therefore skips every module whose key is unchanged. See the `trust` facet.
Owner, 2026-12-19: "we test what we don't already have passing". Replaces the
closure-only MOD-8 (WAY-13). The key and how an env declares its identity
(`envs:` in the workspace file, `verify[].identity` in the module) are in
SPEC §2.4 (WI-0030).

**MOD-9 — Facets are part of the module.** Authored facets (runtime, workflow,
state machines) are committed beside the code and hashed with it. Derived
facets (anatomy, requirements, tests, interfaces) are generated — never draw
them by hand.

**MOD-10 — A human approves.** Agents may write everything above. Only a human
approves a module or a block; approvals are stored in the traveler with the
hash they approved, so any later change shows as `changed`.

**MOD-11 — Portable by construction.** Copying the directory plus its required
interface modules into another workspace must be enough to build and host-test
it there. If it is not, MOD-1 or MOD-4 was broken.

**MOD-12 — A module declares its entry points: task, hook, api.** A *task* runs
on its own schedule (periodic task, loop, worker, cron), a *hook* runs when
something happens (ISR, callback, event handler, webhook), an *api* runs when
another module calls it. The dev kit gives the three words and draws them the
same way everywhere; which tasks, hooks and APIs exist is the owner's content.
Owner, 2026-12-19. In `module.yaml`: `entries:` lists the tasks (`period`) and
hooks (`trigger`), each with what it `runs`; every interface in `provides` is
an api entry point (SPEC §2). Views draw a task as a teal pill with a timer, a
hook as an amber hexagon with a bolt, an api as an interface with a plug. (WI-0024.)

**MOD-13 — Standard module kinds (proposed, WI-0026; the owner confirms).**
`kind:` should be one of: `repo`, `subsystem`, `standard`, `docs`,
`interface`, `driver`, `service`, `port`, `board`, `app`, `tool` (a program
people run: build tool, flasher, test rig), `script` (a single script),
`firmware` (an image for a device), `api` (a service API), `protocol` (a
communication protocol: custom framing, HTTP over TCP/IP, ...). Another kind is
allowed; validate reports it as info `module-kind-nonstandard`. A tool's own
scripts (role `tools`) show as blocks in its module's overview with their
header comment as the text, and open as code (SPEC §3.1, §5.2).

**MOD-14 — A repo says what it ships.** Files a repo delivers (docs, configs,
packaging, the build that makes an image) have the artifact role
`deliverable`. The repo's derived `deliverables` view shows them beside its
record trail: releases, versions, release reports, approvals, travelers
(SPEC §3.1, WI-0025).

## Generated files

| file | written by | committed | purpose |
|---|---|---|---|
| `module.lock.json` | `devkit lock` | yes | file hashes, module hash, closure hash |
| `traveler.json` | `devkit verify` (approvals: the hub, SPEC §4.10) | yes | verification records and approvals |

Never edit either by hand; a hand-edited traveler is a forged signature.

## Facets in this module

- `workflow` — how a module gets developed, step by step.
- `shape` — what the directory looks like, using the SHT3x driver.
- `trust` — hash, traveler, and the no-re-test rule.
- `portability` — moving a module to another product.
