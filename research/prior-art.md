# Prior art for the "diagram platform" (module + facet + traveler + work items)

Research date: 2026-12-18. Items marked (unverified) rest on background knowledge, not a fresh web check.

## 1. Bottom line

- The whole thing does not exist as one open-source product. Every piece exists separately; the integrated pattern (module directory + hashed manifest + traveler + facets + ticket threads) does not.
- Closest tools worth growing from, ranked:
  1. **LikeC4** (MIT): text model compiled to many views, nested drill-down, MCP server, React/web-component embedding. Best base for the "semantic model + many views" core. Write support through MCP is unverified (the listed tools look read/query oriented).
  2. **Eclipse Sprotty + GLSP** (EPL): model lives on a server, diagram is a thin client. This matches "engine exposes model via MCP/API, web UI is a client". Heavier, Java/TypeScript, steeper learning curve.
  3. **F Prime FPP** (NASA, open source): the best embedded precedent for components, typed ports, topologies, and a topology visualiser. Borrow its ideas rather than adopt it (it is a full flight framework).
  4. **StrictDoc / Sphinx-Needs** (open source): requirements-in-text with trace to source and tests, plain files in git.
  5. **Beads (MIT) as the work-item layer**; React Flow (MIT) + elkjs as the canvas if you build your own.
- Nothing found does the traveler idea as a product. The established mechanism is content-hash-keyed caching (Bazel) plus signed attestations (in-toto test-result predicate).

## 2. Vocabulary

| Your word | Established term | Source |
|---|---|---|
| facet | view (conforming to a viewpoint) | ISO/IEC/IEEE 42010; Kruchten 4+1 |
| stakeholder concern | concern | 42010 |
| philosophy block | architecture rationale / viewpoint catalog | 42010, arc42 |
| module / subsystem | component, container (C4), system/component (Backstage), package | C4, Backstage, SysML |
| drill-down | hierarchical decomposition / levels of abstraction | C4, Arcadia |
| foundation / platform / product | domain engineering / application engineering (product line) | Software Product Lines |
| product strings modules together | composition root; topology | DI folklore; F Prime topologies |
| dependency passed in (I2C bus) | dependency injection via port/interface; facade + backend | F Prime ports, Pigweed facades |
| ICD | interface specification; AsyncAPI/OpenAPI/FPP port definitions | OpenAPI, FPP |
| manifest with hashes | component descriptor + lockfile; artifact digest set | Backstage, idf_component.yml, Nix/Bazel digests |
| traveler | attestation / provenance (test-result predicate) | in-toto, SLSA. "Traveler" is a manufacturing term for a document that follows a lot through production. |
| "don't retest unchanged" | hermetic action caching; affected-graph | Bazel, Nx |
| requirement-to-test trace | traceability matrix | StrictDoc, BASIL, OpenFastTrace |
| work item / ticket thread | issue / bead / task | Beads, Vibe Kanban |
| locked release scope | release plan / baseline; change-control | CM practice (unverified as a single term) |
| diagram = exact mirror | single model, generated views (not round-trip) | Structurizr, LikeC4 |
| exposes model via MCP/API | model server / diagram server protocol | GLSP, LikeC4 MCP |

## 3. Findings

### A. Architecture description and viewpoints

Format per item: what it is; what maps; borrow; shortfall; license; status; link.

- **ISO/IEC/IEEE 42010** (unverified for latest revision): the standard vocabulary for stakeholders, concerns, views, viewpoints, and correspondences between views. Maps directly to "facets for many stakeholders". Borrow: make each facet an explicit viewpoint object that names its stakeholders and concerns; add "correspondence rules" between facets. Shortfall: pure conceptual standard, no tooling. Paywalled standard. Link: https://www.iso.org/standard/74393.html
- **Kruchten 4+1** (unverified): five views (logical, process, development, physical, plus scenarios). Borrow: scenarios as the glue that ties views together; for you, the "mission use case" (blink LED red above 40 C) plays this role. Shortfall: fixed set of views; paper, not tool.
- **arc42** (unverified): a free, pragmatic template with 12 sections (context, building blocks, runtime view, deployment, cross-cutting concepts, decisions, quality, risks, glossary). Borrow: "building block view" + "runtime view" pairing is almost exactly your drill-down plus runtime flow. Open license (CC-BY-SA, unverified). https://arc42.org
- **C4 model** (unverified): four zoom levels (context, container, component, code). Borrow: strict abstraction levels and "one diagram answers one question". Shortfall: assumes services, not firmware; no requirements/test facets.
- **Arcadia / Capella**: method plus Eclipse tool with operational, system, logical, and physical analysis layers; the logical-to-physical split fits "platform vs board". Open source (Eclipse). Active: Capella 7.1.0 released 2026-07-10, and a "Capella for SysON" effort is converging it with SysML v2. Shortfall: heavy desktop Eclipse RCP tool, not text-first. Link: https://mbse-capella.org/ and https://metrics.eclipse.org/projects/polarsys.capella/
- **SysML v2 + SysON**: SysML v2 was formally adopted by OMG June 2025, with a textual notation and a standard REST API; the spec was updated in March 2026 for ISO submission. SysON is the open-source (EPL 2.0) web modeler, Eclipse project; release 2026.12.0 shipped a new text parser/serializer. Borrow: text-first model plus API is the right shape; the Pilot Implementation is reference code. Shortfall: systems-engineering vocabulary, heavy for a firmware dev. Links: https://mbse-syson.org, https://github.com/systems-modeling/sysml-v2-release
- **AADL / OSATE**: SAE AS5506, targeted at real-time embedded systems; describes software and execution platform (hardware) components with analysis (timing, scheduling). OSATE is Eclipse-based, EPL. An AADL library for SysML v2 was released (Galois, with SEI). Borrow: explicit hardware/software binding and threads/ports vocabulary. Shortfall: niche, academic/aerospace flavor, Eclipse tooling (current activity level unverified). https://osate.org

### B. Architecture-as-code with drill-down

- **LikeC4**: MIT, models in `.c4` files, many views from one model, custom element kinds and any nesting depth, VS Code extension, static site and React export, and an MCP server (`@likec4/mcp`) that lets agents query the resolved model. The listing shows 7 tools; whether any write is unverified. Borrow: a "specification" block that defines your own element kinds (module, driver, product). Shortfall: no requirements, tests, or hashes; not firmware-aware. Active (2026 listings). https://github.com/likec4/likec4
- **Structurizr**: C4 reference implementation, DSL, a standalone MCP server for validate/parse/export. Moving to an open-core model: CLI/Lite/on-prem were open source but the maintainer says that is not sustainable (Patreon post); cloud service reached end of life in 2026. Shortfall: licensing direction uncertain, C4-only. https://docs.structurizr.com
- **Ilograph**: text-based multi-perspective diagrams (same resources, different "perspectives"). Closest to "facet" in wording. License: commercial SaaS with free tier (unverified). https://www.ilograph.com
- **IcePanel**: closed SaaS C4 modeler with tags, flows, and drafts; free tier limits 100 model objects. Not a base; useful for UX ideas (overlays, flows). https://icepanel.io
- **D2**: text-to-diagram language, MPL 2.0; Terrastruct wound down in Sept 2026 and the project moved to a non-profit model with its TALA layout engine open-sourced. Shortfall: a drawing language, not a semantic model. https://d2lang.com
- **Diagram-as-truth + AI**: **Solarch** (diagram compiles deterministically to NestJS skeleton, then AI fills function bodies; strict one-way, backend-only, product launch stage), **BlueLens** (visual design as source of truth, AI implements; early-stage dev.to write-up), **Archify** (AI emits JSON IR, deterministic compiler renders and checks "repo evidence"). All are young, small, and web/backend oriented; none handle firmware, multi-repo, or verification. Borrow Solarch's two-stage idea: deterministic skeleton, then AI fills only the bodies. https://www.producthunt.com/products/solarch, https://dev.to/nathan_kamokoue/how-i-built-an-architecture-diagram-tool-that-actually-stays-in-sync-with-your-code-1jdi
- Also: **C4Loom** (MIT MCP server generating Structurizr workspaces) and an ArchiMate MCP server that writes Archi files, showing write-capable architecture MCPs do exist.

### C. Component-based embedded frameworks

- **F Prime (F´) + FPP**: NASA/JPL open source (license Apache 2.0, unverified). FPP is a text modeling language for components, typed ports, commands/events/telemetry/parameters, and topologies; it generates C++ boilerplate and a visualiser draws topology graphs. v4.0.0 released 2025-08-07, v4.1 docs exist, workshops held Feb 2026 and planned for 2027, so active. Subtopologies provide recursion. Maps to: module = component, product = topology, dependency injection = port connections. Shortfall: tied to its own C++ framework/GDS, not a generic project mirror; no requirement/test facets. This is the strongest embedded precedent. https://nasa.github.io/fpp/fpp-users-guide.html, https://fprime.jpl.nasa.gov
- **Zephyr**: `west.yml` manifests pin multiple repos by revision (multi-repo workspace); modules are repos with `zephyr/module.yml`; devicetree + bindings describe hardware; Twister runs tests and device testing. Open source (Apache 2.0, unverified). Borrow: manifest-repo pattern for cross-repo products. Shortfall: module identity is repo plus git revision, not content hash; the manifest lists repos, not files.
- **ESP-IDF component manager**: `idf_component.yml` at the component root declares dependencies, versions, and conditional deps; registry-based. Closest to "portable directory with manifest", but version-number based and registry-centric. Active (IDF v6.0 planned). https://docs.espressif.com/projects/idf-component-manager
- **Open-CMSIS-Pack / CMSIS-Toolbox**: PDSC XML describes components, dependencies, devices, boards; csolution YAML composes a project; CMSIS-Toolbox 2.12+ integrates with west. Open source (Apache 2.0, unverified). Borrow: the separation of pack (platform) from solution (product). Version-number based. https://open-cmsis-pack.github.io
- **Pigweed**: module directory convention (`pw_*`), facades with swappable backends selected by build flags; GN/Bazel/CMake. This is the best "injected interface via agreed base interface" story at the C++ level. Open source (Apache 2.0, unverified); activity unverified. Shortfall: structure convention, no traceability or verification record.
- **PlatformIO `library.json`, AUTOSAR SWCs, ROS 2 packages/interfaces, Mbed**: PlatformIO and ROS 2 have manifests and typed interfaces (ROS 2 `.msg/.srv`), AUTOSAR has formal SWC ports (spec paywalled/licensed). Not researched in depth (unverified); Mbed status unverified.
- **Verdict**: no single one has "manifest with file hashes + injected interfaces + verification record". FPP (ports/topology) + Pigweed (facade/backend) + Zephyr (multi-repo manifest) together cover the interface and composition side.

### D. Requirements and traceability as code

- **StrictDoc**: plain-text requirement documents (SDoc), links to source files and tests, trace index, HTML/ReqIF/Excel/Sphinx export, Apache 2.0, v0.27.0 July 2026, active; a technical note covers a Zephyr requirements use. Best fit for text-in-repo plus graph.
- **Sphinx-Needs**: typed need objects with relations inside Sphinx docs; widely used for REQ -> ARCH -> CODE -> TEST -> RESULT chains in industry write-ups. Strong graph rendering (needflow). License MIT (unverified).
- **Doorstop**: one YAML file per requirement in git; the older approach that StrictDoc grew from (license unverified).
- **OpenFastTrace**: Java tool; coverage tags in source and tests chain items through "needs" relations. Fast, simple (license unverified).
- **BASIL (ELISA, Linux Foundation)**: web tool with requirement/test-spec/test-case/test-run work items, a design-SBOM link, and repo scanning; born for ISO 26262 certification. Heavier server app with a database, less "plain files". https://github.com/elisa-tech/BASIL
- Which trace tests to requirements and render graphs: Sphinx-Needs (graph rendering), StrictDoc (trace index and views), BASIL (matrix). None do hash-based "already verified" logic.

### E. Content-addressed verification

- **Bazel / Buck2 / Pants**: actions are keyed by input hashes; Bazel caches test results and a remote cache stores an action cache plus a content-addressable store, so an unchanged test is replayed rather than rerun. Correct only for hermetic, reproducible actions (important for hardware-in-the-loop tests, which are not hermetic). All open source and active.
- **Nx / Turborepo**: "affected" computation and remote caches, easier adoption, weaker hermeticity guarantees (need correctly declared inputs).
- **Nix**: content-addressed store and reproducible builds (unverified for 2026 status).
- **in-toto + SLSA + Sigstore**: in-toto Statements bind a predicate to a subject with digests; the predicate catalog includes SLSA Provenance and a generic **test-result** predicate (v0.1, "a generic schema to express results of any type of tests"). Sigstore signs and logs. **This is the established home for "traveler".** SBOM formats (SPDX, CycloneDX) cover the manifest side (unverified details). https://github.com/in-toto/attestation, https://slsa.dev
- Gap: attestations assume a binary artifact subject; you would use the module's manifest digest as subject, plus the requirement set digest and test-environment identity (host vs board serial) as predicate fields.

### F. Catalogs, descriptors, MDE history

- **Backstage catalog**: `catalog-info.yaml` at repo root; kinds Component, API, Resource, System, Domain, Group, User, Location; relations like ownsBy, providesApi, consumesApi, partOf. CNCF incubating (as of April 2026 per a training site). Open source (Apache 2.0, unverified). Borrow: the per-repo descriptor and typed relations; fits "plain text beside code". Shortfall: no drill-down views, no verification. https://backstage.io/docs/features/software-catalog/descriptor-format
- **OpenAPI / AsyncAPI**: machine-readable interface specs; AsyncAPI fits event/message ICDs, but neither fits register maps or interrupts; FPP ports or your own ICD schema are a better match for firmware (unverified).
- **MDE history (UML, CASE, round-trip)**: see section 5.
- **Software Factories (Greenfield & Short, 2004)** and **software product lines** (unverified for details): factories bundle a DSL, patterns, and templates for a product family; product lines separate domain engineering (platform) from application engineering (product), with feature models. This is your three-layer idea. The Microsoft DSL Tools effort faded, a caution that heavy graphical-DSL tooling is hard to sustain.

### G. Agent orchestration and spec-driven development

- **GitHub Spec Kit**: MIT, Python CLI, spec -> plan -> tasks -> implement for 30+ agents; about 147k GitHub stars (Nov 2026 snapshot). Per-feature specs, no architecture model.
- **OpenSpec** (Fission-AI, MIT): change-centric specs, lighter; on the Thoughtworks Radar at "Trial" (Nov 2026).
- **BMAD-Method**: role-based multi-agent method; license shown as "NOASSERTION" in one tracker (check before reuse).
- **Kiro (AWS)**: proprietary spec-driven IDE (requirements, design, tasks; EARS notation); paid tiers. Not a base.
- **Beads + Gas Town + Gas City** (Steve Yegge): Beads is a git-native, dependency-aware work-item ledger for agents (MIT, v1.0 in April 2026). Gas Town is a multi-agent workspace manager (MIT); Gas City (v1.0 April 2026, MIT) is its reusable SDK. Caveat: in Aug 2026 Yegge said Gas Town "fell apart" with a newer Opus model, so treat Gas Town as unstable; Beads is the reusable piece. Strongest candidate for the work-item layer.
- **Claude Code subagents and agent teams**: subagents report back to a parent; agent teams (experimental, Feb 2026) share a task list and message each other. Close to "master orchestrator + routed threads" but the product is closed source and the feature flagged experimental.
- **Vibe Kanban** (Apache 2.0): board where card = worktree = agent; Bloop shut down April 2026 and the project continued community-maintained, so bus factor is a risk. **Conductor** (Melty): closed Mac app, worktree per agent. **Kandev** (AGPL-3.0): multi-repo tasks, Jira/Linear import; AGPL is a licensing constraint.
- None enforce "no commit without a locked release plan"; that policy layer is yours.

### H. Canvas and diagram engines

- **React Flow / xyflow**: MIT; current major version 13 per its site; paid Pro for support and examples. Simplest base for custom nodes, nesting, and drill-down. Shortfall: you write all semantics.
- **tldraw**: since SDK 4.0 (Sept 2025) source is public but production use needs a license key (free hobby tier shows a watermark; commercial license removes it). Not open source in the usual sense; avoid as foundation.
- **Eclipse Sprotty / GLSP**: Sprotty is an open-source client-side diagram framework with a client/server model; GLSP defines a protocol where the server owns the model and the client renders. Sprotty is active (releases 1.x, commits through Nov 2026); GLSP is on a roughly quarterly release cycle. Closest architectural match to "engine + thin UI". Steep learning curve, Theia/VS Code centric. https://sprotty.org, https://eclipse.dev/glsp
- **Langium** (grammar workbench for DSLs, MIT, unverified): gives you a parser, LSP, and generator for a custom text language; Sprotty integrates with it. Good for your own manifest/model language.
- **elkjs / ELK** (EPL, unverified): layered auto-layout with ports and hierarchy, which suits nested modules with ports; Terrastruct measured TALA against ELK.
- **JointJS** (MPL core, paid JointJS+, unverified), **Excalidraw** (MIT, hand-drawn whiteboard, unverified), **draw.io/maxGraph** (Apache 2.0, unverified; your memory preference of draw.io plus SVG export is a good fit for static exports).

## 4. Ideas worth stealing

1. Viewpoint as a first-class object naming stakeholders and concerns (42010).
2. A "scenario" (mission use case) that stitches all facets together (Kruchten 4+1).
3. One model, many generated views; hand-drawn layout is stored separately (Structurizr, LikeC4).
4. User-defined element kinds via a specification block (LikeC4).
5. Typed ports plus topology; the product file is the topology and the drill-down is a subtopology (F Prime).
6. Facade plus swappable backend for the injected I2C bus (Pigweed).
7. Manifest-repo pin for multi-repo products (Zephyr west).
8. Per-repo descriptor with typed relations (Backstage).
9. Deterministic skeleton first, AI fills only bodies (Solarch).
10. Requirement chain REQ -> design -> code -> test -> result with graph rendering (Sphinx-Needs, StrictDoc).
11. Traveler as a signed in-toto test-result statement keyed by manifest hash and test environment (in-toto, Bazel cache key).
12. Git-native, dependency-aware work items with per-item agent threads (Beads).
13. Worktree per work item for isolation (Vibe Kanban, Conductor).
14. Server owns the model, client renders; operations are commands against the model (GLSP).
15. Agent-visible evidence links from nodes to source lines (Archify "repo evidence").

## 5. Known failure modes

- **Round-trip engineering** (UML/CASE era): keeping diagram and code mutually editable demands lossless two-way mapping, which fails because code carries information diagrams lack and vice versa. Implication: one-way semantic model, with code generated or checked against it, and "check drift" rather than "sync".
- **Diagrams as drawings**: stale as soon as code moves. Implication: a drift check in CI against real files (Archify evidence links, manifest hashes).
- **Heavy graphical DSLs and tooling** (Software Factories, Eclipse-era MBSE): costly to maintain, locked into one IDE. Implication: plain-text model files plus a thin viewer.
- **Over-formal process** (full SysML/AADL adoption): high up-front cost so engineers skip it. Implication: ship the 3 facets that pay off first (runtime flow, ICD, trace+test).
- **Cache false hits**: hardware-in-the-loop tests are not hermetic, so a hash match may not guarantee the result. Implication: include board identity, firmware build, and fixtures in the traveler key, and set expiry rules.
- **Agent orchestrators decaying with model changes** (Gas Town report): do not depend on one orchestrator's prompts; keep the work-item data model separate from the runner.
- **Vendor/license drift**: Structurizr open core, tldraw keyed license, Terrastruct wind-down, Vibe Kanban's company closure within a year. Implication: prefer MIT/Apache cores you could fork.

## 6. Sources

- LikeC4: https://github.com/likec4/likec4 , https://mcp.so/servers/mcp-likec4
- Structurizr: https://docs.structurizr.com/ai , https://docs.structurizr.com/products , https://www.patreon.com/Structurizr/posts/introducing-146923136
- IcePanel comparison: https://icepanel.io/blog/icepanel-vs-structurizr
- D2: https://d2lang.com , https://www.thoughtworks.com/radar/tools/d2
- Solarch: https://www.producthunt.com/products/solarch ; BlueLens: https://dev.to/nathan_kamokoue/how-i-built-an-architecture-diagram-tool-that-actually-stays-in-sync-with-your-code-1jdi ; Archify: https://betterstack.com/community/guides/ai/archify-architecture/
- SysON: https://mbse-syson.org , https://doc.mbse-syson.org/syson/main/user-manual/release-notes/release-notes.html ; SysML v2 release: https://github.com/systems-modeling/sysml-v2-release
- Capella: https://metrics.eclipse.org/projects/polarsys.capella/ , https://blog.obeosoft.com/capella-for-syson
- AADL/OSATE: https://osate.org/about-osate.html , https://www.galois.com/articles/galois-releases-aadl-library-for-sysmlv2
- F Prime/FPP: https://fprime.jpl.nasa.gov/news/2025/08/07/f-prime-v400-released , https://nasa.github.io/fpp/fpp-users-guide.html , https://fprime.jpl.nasa.gov/v4.1.0/docs/how-to/develop-subtopologies
- Zephyr: https://docs.zephyrproject.org/latest/develop/modules.html , https://docs.zephyrproject.org/latest/develop/west/manifest.html
- ESP-IDF manifest: https://docs.espressif.com/projects/idf-component-manager/en/latest/reference/manifest_file.html
- Open-CMSIS-Pack: https://open-cmsis-pack.github.io/cmsis-toolbox/
- Pigweed module structure: https://pigweed.googlesource.com/pigweed/sandbox/+/refs/heads/coverage/docs/sphinx/module_structure.rst
- StrictDoc: https://strictdoc.readthedocs.io ; OpenFastTrace: https://github.com/itsallcode/openfasttrace ; BASIL: https://github.com/elisa-tech/BASIL , https://elisa.tech/ambassadors/2026/04/01/elisa-seminar-recap-notes-from-requirements-to-code-managing-end-to-end-traceability-with-basil/ ; Sphinx-Needs example: https://www.rt-rk.com/?p=19863
- in-toto predicates: https://github.com/in-toto/attestation/blob/v1.0.2/spec/predicates ; SLSA/in-toto: https://slsa.dev/blog/2023/05/in-toto-and-slsa
- Bazel remote cache: https://preview.bazel.build/remote/caching.md ; Nx vs Bazel: https://nx.dev/docs/kb/nx-vs-bazel
- Backstage: https://backstage.io/docs/features/software-catalog/descriptor-format
- Spec-driven comparisons: https://www.testmuai.com/blog/spec-driven-development-tools/ , https://www.thoughtworks.com/radar/tools/openspec , https://infoq.com/news/2025/08/aws-kiro-spec-driven-agent
- Beads/Gas Town: https://steve-yegge.medium.com/gas-town-from-clown-show-to-v1-0-c239d9a407ec , https://github.com/orgs/gastownhall/repositories , https://simonwillison.net/2026/Aug/4/steve-yegge/ , https://rywalker.com/research/gas-city
- Agent teams: https://code.claude.com/docs/en/agent-teams
- Vibe Kanban / Conductor / Kandev: https://github.com/BloopAI/vibe-kanban , https://nimbalyst.com/compare/nimbalyst-vs-conductor-vs-vibe-kanban/ , https://github.com/kdlbs/kandev
- tldraw license: https://tldraw.dev/legal/tldraw-license , https://tldraw.dev/sdk-features/license-key
- React Flow: https://reactflow.dev ; Sprotty: https://metrics.eclipse.org/projects/ecd.sprotty/ ; GLSP: https://projects.eclipse.org/projects/ecd.glsp/governance
