# Software engineering foundation overview

The development mechanism on one screen — how a piece of software is shaped, proven, remembered and seen. Open any block for its standard.

<a id="work"></a>
## Planned work first

Every change starts as a work item inside a release whose scope is locked. Each item has its own thread for questions between agent and human.

<a id="shape"></a>
## Everything is a module

A folder with a manifest. It carries its own requirements, tests, docs and diagrams as plain files. Same shape at every size, so modules nest.

<a id="layers"></a>
## Layers point one way

Foundation (how we build), platform (what we reuse), product (what we ship). Dependencies only point down.

<a id="inject"></a>
## Parts are handed in

A module never reaches out for what it needs. The product hands it in through an agreed interface, so the module can move to another product unchanged.

<a id="formats"></a>
## All plain files

YAML, JSON and Markdown beside the code, each with a schema. Take the platform away and the repo is still a normal repo.

<a id="tests"></a>
## Tests live in the module

Each requirement names the test that proves it. The tests, the fakes and the setup travel with the module.

<a id="hash"></a>
## Hash the files

The engine hashes every file of a module and of everything it depends on. Same files, same hash, on any machine.

<a id="traveler"></a>
## Record what was proven

The traveler: each test run and each human approval, bound to the hash it was made against.

<a id="noretest"></a>
## Unchanged, so not re-tested

If the hash is the one already proven, the result still stands. Only what changed, and what is built on it, goes stale.

<a id="views"></a>
## Many views, one module

Flow, interfaces, requirements, tests, files, work — each a diagram of the same module, for whoever needs that angle.

<a id="approve"></a>
## A human approves blocks

Approval is bound to a hash. When a block changes after approval, it shows as changed, with what changed since.
