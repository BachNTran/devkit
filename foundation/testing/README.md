# Testing levels

Tests belong to the module they test and live in its directory. Each level a
module needs is one `verify` environment in its `module.yaml`; each test case
is one entry in its `testplan.yaml`.

| level | env | runs on | stands in for the world | proves |
|---|---|---|---|---|
| 1 Unit with fakes | `host` | developer machine / CI | **fakes**: recording, scriptable stand-ins for each required interface | the module's logic and its use of the interface contract — byte sequences, error paths, timeouts |
| 2 Behavioural simulation | `host` or `host-sim` | developer machine / CI | **simulations**: models that behave like the physical thing over time (a room that warms up, a sensor that drifts or stops answering) | the composed behaviour — the alarm trips, clears with hysteresis, reports a fault |
| 3 On-target sanity | `hw:<board>` | a dev unit on the bench | nothing — real MCU, real sensor, real LED | the hardware assumptions: addresses, timing, electrical behaviour, the build for the real toolchain |

## Rules

**TST-1 — Every requirement is verified at the lowest level that can prove
it.** Byte-level protocol behaviour is a level-1 case. "Clears after cooling
2 °C" is a level-2 case. "Responds at address 0x44 on DevKit A" is level 3.
Do not push a check up a level because it is easier to write there.

**TST-2 — Fakes and simulations are modules' artifacts, not test scaffolding
scattered in a repo.** The interface module owns the fake (`fw.hal.i2c` ships
the fake bus). The product owns behavioural simulations of its world
(`thermo.sim`). Shared helpers (assertions, the `DEVKIT-TC` reporter) live in
`fw.testkit`.

**TST-3 — One output line per case.** Test executables print
`DEVKIT-TC <TC-ID> PASS` or `DEVKIT-TC <TC-ID> FAIL` on stdout. The engine
records per-case results from these lines; a case in the plan with no line is
`not-run` and fails the env.

**TST-4 — Hardware envs are per board.** `hw:devkit-a` and `hw:carrier-b` are
different environments with different records. Passing on one says nothing
about the other.

**TST-5 — Manual attestation is allowed and labelled.** If an on-target check
cannot be automated, the env has `manual: true` and a `procedure` file. The
person who ran it records the result with `devkit verify --env hw:devkit-a
--attest pass --note "..."`. The record says `by: human`, so nobody mistakes
it for an automated run.

**TST-6 — No re-test of an unchanged closure.** A passing record whose closure
equals the current closure stands. Re-running it is waste. See the
`no-retest` facet for the cases where a re-test *is* required.

**TST-7 — Flaky tests count as failures.** A case that passes on retry is recorded as it
first ran. Fix the test or the code; never wrap a retry around a case.

**TST-8 — Tests never reach into another module's source.** A test links the
module under test, its required interfaces' fakes, and `fw.testkit`. If it
needs more, the module boundary or the interface is wrong.

**TST-9 — Test cost follows the change, not the codebase.** Running every
regression test on every change makes each change slower as the software grows.
Instead: test each module inside itself at the lowest level that proves it
(TST-1); prove interfaces once with contract tests that every implementation
passes (LAY-4); re-run only the changed closure (TST-6, REV-4). End-to-end
tests stay few and cover the composition root. Adopt established practice for
the rest (test pyramid, test impact analysis, build caching), researched in
WI-0016.

**TST-10 — Test the layer that changed; trust the layers below by their
record.** Drivers, peripherals and services prove their own behaviour, faults
included (a damaged or silent sensor), in their own modules, on and off
hardware. A change to business logic is tested by injecting values through the
interface: inject low humidity, see the LED blink. The app still tests its
reaction to each outcome the interface contract defines (`read failed` → show
fault) with a fake, but never re-tests how the hardware fails. Owner,
2026-12-19.

**TST-11 — Critical pieces add formal proof.** A module whose failure is
unacceptable (a safety interlock, a scheduler, a protocol state machine) adds a
formal verify env beside its tests: a TLA+ model of its design checked with TLC,
or bounded model checking of its C code (e.g. CBMC). The proof is a verify
record like any other, bound to the same key (MOD-8). Owner, 2026-12-19.
In the samples: `fw.os.sched` (WI-0031) and `fw.drv.sht3x` frame parsing,
CRC and conversions (WI-0041), each a `formal` verify env with `kind: formal`
cases. What stays with tests is listed in the design review of 2026-12.

**TST-12 — A release has a written routine and a full report.** The release
routine is a facet and a doc: what is discovered, which envs run (skipped ones
say why), which test types, and who attests the manual ones. It produces one
report per release listing every module, its key, its result and its evidence.
(WI-0032.)

**TST-13 — Incremental verification in the dev loop.** An agent building or fixing never
reruns every test. The dev loop (`tools/check.sh`) reruns only the tests
of modules whose verification key changed (MOD-8: own files, dependencies, env
identity, build flags) and keeps the last pass of the rest. Every test at once
(`check.sh --full`) is for the release routine (TST-12) or a record in doubt.
Owner, 2026-12-20: "agent building developing will not run all everytime".

**TST-14 — Verification keys chain by module.** An upper layer (integration, system,
any layer) is keyed by the keys of the modules it uses directly, never by the
source files below them. A change travels up one link at a time: the changed
module's key changes, so does each module that uses it, and nothing beside that
path reruns. Owner, 2026-12-20: "the upper layer link like chain … not
integration layer link to every individual source, rather module".

![Change impact analysis: selective re-verification](../../docs/architecture/change-impact.svg)

## Facets

- `levels` — the three levels and what stands in for what.
- `no-retest` — the rule, and its honest limits.
