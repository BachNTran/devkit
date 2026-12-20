# Version numbers

Repos and releases carry a version `MAJOR.MINOR.PATCH`. Modules do not: a
module is identified by its content hash (MOD-3).

## Rules

**VER-1 — Three numbers, each a u16.** `MAJOR.MINOR.PATCH`, each 0–65535.
Owner, 2026-12-19: "3 digit u16 for version".

**VER-2 — Patch on every change.** Every committed change bumps PATCH of the
repo it changes.

**VER-3 — Minor at a good checkpoint.** When a set of changes is checked and
worth stopping at (a released `R-*` release, a handoff checkpoint), bump MINOR
and reset PATCH to 0.

**VER-4 — Major for a major change.** A change that breaks the file formats,
the engine API or the MCP tools for existing workspaces bumps MAJOR and resets
MINOR and PATCH to 0.

**VER-5 — Modules are hashed, repos are versioned.** VER-1..4 apply to repos
(dev kit, cores, projects) and releases; a module's identity is its hash
(MOD-3) and its history is its traveler. A repo version records its modules'
hashes (REV-3), so the two work together.

Where it is kept and how it moves (WI-0020, SPEC §1.1): the repo's version is
`version:` in the module.yaml at the repo root (no other module may carry
one); `devkit version <repo> bump patch|minor|major` moves it and writes a
version manifest, `<repo work>/versions/<version>.json`, with the hash of every
module in the repo (REV-3). `devkit version` lists each repo's version and
what changed since its manifest. Starting points: the dev kit 0.4.0 (R-0.4.0),
core and thermo-alarm 0.1.0. Not yet automated: the check that every commit
bumped PATCH (VER-2).


**VER-6 — Releases are named, versions are earned.** A planned release has a
name and a sequence id (`REL-7`), never a version number. When it ships it gets
the next version by VER-2..4, usually a patch; minor only at a real checkpoint.
The dev kit's version is bumped on every merged change, never reset to an older
number to silence a warning. Owner, 2026-12-20 (hub chat): "I still see 0.4.0 and
you cycle through minor release too soon, seem like you abusing the number …
X.Y.Z".

## Facets

- `bump` — which number moves when.
