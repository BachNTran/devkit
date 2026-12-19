# The principles

The whole philosophy on one screen. Open any block for the standard that elaborates it.

<a id="p1"></a>
## 1 Everything is a module

A module is an enclosed group of something — a repo, a driver, an interface, a doc set, this standard. It is a directory with a `module.yaml`. Same shape at every scale, so the same tools and the same habits apply everywhere.

<a id="p2"></a>
## 2 Layers and tiers

**Foundation** says how we build. **Platform** holds reusable pieces with no mission. **Product** composes platform modules for a mission and owns the business logic. Dependencies only point down.

<a id="p3"></a>
## 3 Inject interfaces

A driver requires `i2c_bus`; it never includes the MCU's I2C. The product's composition root creates the concrete bus and passes it in. The interface module travels with the driver.

<a id="p4"></a>
## 4 Tests live inside

Each module carries its own tests at every level it needs — host unit tests against fakes, host tests against behavioural simulations, on-target sanity per hardware environment. Each level is a `verify` env.

<a id="p5"></a>
## 5 Content-addressed trust

A verification record is bound to the module's closure hash. Unchanged closure means still verified — do not re-test. Changed means `stale`, visibly, for it and its dependants. The cost of a change stays local.

<a id="p9"></a>
## 9 Plain files first

Without the engine a repo is still a normal repo. Every Dev Kit file is YAML, JSON or Markdown beside the code; the build never depends on the engine. The formats are documented and schema-checked.

<a id="p6"></a>
## 6 Diagrams are a model

Facets are nodes and edges with meaning, not drawings. Design intent is authored; machine truth is derived. The developer drives the design, the LLM fills in code, and every authored block carries a hash and a review state. Only a human approves.

<a id="p7"></a>
## 7 Many facets, one module

Overview, runtime, interfaces, requirements, tests, anatomy, toolchain, docs, workflow, work — one view per stakeholder question, all from the same files. Show a lot; never everything at once.

<a id="p8"></a>
## 8 Planned work only

Every change is a work item with its own thread, inside a release whose scope is locked before work starts. More scope means a new release. Nothing is committed or released outside a locked release.

<a id="p10"></a>
## 10 Docs at the right scope

Markdown at the scope it describes, rules cited by id, a draw.io-style SVG near the top (DOC-1..6).

<a id="p11"></a>
## 11 Instructions written down

What the owner says about how to work becomes a numbered rule in the right standard, not agent memory (WAY-1).

<a id="c-lang"></a>
## Rules for C modules

The principles applied to C firmware — layout, naming, interface structs, no heap, one CMake target per module, test output lines.
