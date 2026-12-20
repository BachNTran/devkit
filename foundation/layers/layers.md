# Layers and composition

![Three tiers, each its own repository](tiers.svg)

Every module declares `layer: foundation | platform | product`. The layer says
what the module is allowed to know about.

| layer | holds | knows about | example |
|---|---|---|---|
| foundation | how we build: standards, rules, schemas | nothing below it | `foundation.module` |
| platform | reusable pieces with no mission: HAL interfaces, device interfaces, drivers, services, ports, test kits, tooling | foundation; other platform **interfaces** | `fw.drv.sht3x`, `engine` |
| product | the mission: business logic, configuration, composition root | foundation; platform modules | `thermo.app.monitor` |

## Rules

**LAY-1 — Dependencies point down or sideways to interfaces, never up.** A
platform module never requires a product module. A product module may require
platform interfaces and compose platform implementations.

**LAY-2 — The platform has no mission.** If a platform module contains a
threshold, a product name, a pin number for one board, or a decision about
what the device is *for*, it is in the wrong layer. The SHT3x driver measures;
it does not decide that 30 °C is too hot.

**LAY-3 — Requires names an interface, never an implementation.**
`requires: [{ interface: "fw.hal.i2c#i2c_bus", as: bus }]`. The driver
includes `i2c_bus.h`, which declares a struct of function pointers plus a
context pointer. It never includes an MCU vendor header.

**LAY-4 — Interface modules are small and stable.** An interface module holds
the header, the ICD (`provides` with operations), the fake, and contract tests
any implementation must pass. Changing it makes every dependant stale, so it is
changed deliberately and in its own work item.

**LAY-5 — One composition root per product image.** Exactly one module
(`thermo.app.main`) creates concrete objects: the MCU's I2C port, the SHT3x
device, the LED, the scheduler. It passes interfaces in and starts the
scheduler. Nothing else calls a constructor of a concrete peer.

**LAY-6 — Business logic sees only interfaces.** `thermo.app.monitor` is given
an `env_sensor` and an `indicator`. It does not know that the sensor is an
SHT3x on I2C, so it is tested on the host against a fake sensor and a
behavioural simulation, and it survives a sensor swap untouched.

**LAY-7 — Ports are platform modules too.** `fw.port.host` implements
`i2c_bus` for host simulation; an MCU port implements it for silicon. Both are
chosen by the composition root, which is how the same product builds for the
host simulator and for the target.

**LAY-8 — The workspace is a module, repos are modules.** Layers are a
property of modules, not of repos. A platform repo may contain a
foundation-layer standard of its own (e.g. a coding rule specific to that
MCU family); the rule is still "point down".

**LAY-9 — Three tiers, each its own repository.** Repos come in three tiers:
the **dev kit** (foundation plus the platform that applies it: engine, viewer,
dev tools), an optional **core** (a framework for a kind of work, shared by one
or more projects, no mission; a project may use none), and **projects** (one
mission each). The dev kit is
installed once on a computer and every project runs off it; a workspace names
it with `foundation:` in `devkit.workspace.yaml`. In this sample the tiers
are folders, `devkit/`, `core/`, `projects/<name>/`, and each will move to a
repository of its own. Tiers group repos; `layer:` still describes each module
(LAY-8): the dev kit holds foundation- and platform-layer modules, a core
holds platform-layer modules, a project holds product-layer modules.

**LAY-10 — Horizontal and vertical decomposition.** Modules split horizontally (layers and tiers:
foundation, platform, product) and vertically (one feature or flow per module
inside a layer). Either way each module stays small, so its dev loop, its
tests and its docs stay small. Owner, 2026-12-19: "design as module, both
horizontal and vertical. So dev loop is small, fast iterative, docs is small".

**LAY-11 — Each tier sets the ground rules for the tier above.** The dev kit's
foundation defines what every module and repo must be. A core (optional:
a project may run on the dev kit alone) defines, in its own foundation-layer
standards, the structure every project on that core must
have (required modules, layout, interfaces to implement), the way the dev kit
does for the foundation level. Owner, 2026-12-19: "core platform has more like
structure of common core project like what required"; "core platform is
optional as per dev".

## Why

Injection keeps each module testable alone and portable as a directory
(see `foundation.module#portability`). It also keeps the cost of change
local: the closure hash of a module only includes the interfaces it requires,
not the concrete peers it will be wired to — so swapping an MCU port re-tests
the composition root, not the driver.


**LAY-12 — Three storage layers per repo.** Each repo keeps three kinds of data,
and only the first is in its main history:
1. *Source*: code, docs, facets, rules, work items, versions — committed on the
   main branch.
2. *Generated*: the offline viewer package and other outputs that can be
   rebuilt at any time — never committed (ignored, rebuilt by `devkit site`).
3. *Records*: agent context and short-term memory, work tracking, cost and
   behaviour logs, chat — kept inside the repo on a separate records branch
   (`devkit/records`, checked out at `.devkit/records/`), pushed with the
   repo but never part of the main branch's history.
Owner, 2026-12-20 (hub chat): "we dont want to clutter the git history of repo
with all the junk … hide inside the repo but not reveal on history".


**LAY-13 — Rules have dev kit defaults; higher layers override them explicitly.**
Every rule that is a choice (coding standard, doc depth, diagram style, test
depth, naming) has a default in the dev kit. A core or project overrides it in
its own manifest, in writing, for its whole scope; the engine applies the
nearest override and shows where a value came from. Owner, 2026-12-20 (hub chat): "devkit has rules and
instruction (coding standard overridden at higher project level) with default
of course".
The defaults are `devkit/foundation/settings.yaml` (coding standard, doc depth,
diagram style, test depth, naming); an override is `settings:` in a core's or
project's `module.yaml`, and the model shows each module's value with the module
that set it (SPEC §2.7, WI-0070).

## Facets

- `tiers.svg` / `tiers.drawio` — the three tiers (generated by `devkit/docs/architecture/gen.py`).

- `layers` — the three layers and the allowed dependency directions.
- `injection` — who passes what to whom in the thermo alarm.
