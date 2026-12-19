# Ten viewpoints, one module

Each viewpoint answers one stakeholder's question. Authored ones carry intent; derived ones are generated from the files and cannot drift.

<a id="runtime"></a>
## runtime

**Firmware developer, reviewer.** What does it do when it runs? Tasks, ISRs, events, state machines — an abstraction of the code's behaviour, not a code flow chart.

<a id="workflow"></a>
## workflow

**Everyone.** What process applies here? Development steps, release flow, a philosophy — like the facets in this foundation layer.

<a id="toolchain"></a>
## toolchain

**Build engineer, agent.** How is it built and with what? Targets, dependency lookup, cross vs host builds.

<a id="docs"></a>
## docs

**New team member.** Where do I start reading? A reading order across READMEs, procedures and external datasheets.

<a id="overview"></a>
## overview

**Everyone.** What is in here and what does it connect to? Child modules and their wiring through interfaces. Derived by default; an authored one (like the workspace map) wins.

<a id="interfaces"></a>
## interfaces (ICD)

**Integrator.** What does this module offer and what must I give it? Provided and required interfaces with their operations — the interface control document, always current.

<a id="requirements"></a>
## requirements

**Systems engineer, QA.** What shall it do, where does each requirement come from, and which test verifies it? Gaps (no verifying test) are visible.

<a id="tests"></a>
## tests

**Test engineer.** How is it proven? Cases grouped per verify env (host, simulation, each board), with live pass / fail / stale from the traveler.

<a id="anatomy"></a>
## anatomy

**Maintainer, agent.** Which files make up the module, in which roles, with which hashes? The lock and traveler appear here too.

<a id="work"></a>
## work

**Lead, orchestrator.** What is planned, in progress, blocked, in which release, touching which modules? Workspace root only.

<a id="same"></a>
## Same files underneath

Every viewpoint reads the same module files. There is nothing to keep in sync by hand — which is the point.
