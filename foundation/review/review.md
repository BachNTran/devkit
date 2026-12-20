# Reviewing modules, not pull requests

Everything is a small, isolated module with a stable interface. So a person
reviews modules, once each, in the dev kit; pull requests are an agents' tool.

## Rules

**REV-1 — Humans review modules, not diffs.** A human reads a module in the
hub (its blocks, docs, interface and code), approves its hash, and never has to
read it again while the hash is unchanged. A change re-opens only the modules
whose hash changed (MOD-10, DIA-5).

**REV-2 — Pull and merge requests are for agents.** Agents open, check and merge
pull requests. A human need not read them. A merge is allowed when every module
it touches is verified and approved at its new hash; that approval is the human
review. Owner, 2026-12-19: "PR/MR reserved for LLM to check, review and merge
in. Not necessarily human reviewed, but human can review each module
individually and approve the version, never touch it again."

**REV-3 — A repo version names its modules' hashes.** Repos carry a version
(VER-1); modules carry a hash (MOD-3) and a log (their traveler). Each repo
version records the hash of every module in it, so a version maps to exact
module states and each module's log says which versions included it. Versions
and hashes work together; they do not compete. The version manifest is
`<repo work>/versions/<version>.json`, written by `devkit version` (SPEC §1.1,
WI-0020).

**REV-4 — Cost grows with what changed, not with the codebase.** A change
touches a few modules; only those are reviewed, and only their closure is
re-tested (MOD-8). With modules composed in layers through stable interfaces,
the closure of a change is roughly one path up the tree: about O(log N) modules
for N modules, and O(1) human reviews per change. It degrades to O(N) only when
an interface everyone uses changes, which is why interfaces are small and change
rarely (LAY-4).

**REV-5 — Modules sized for single-session review.** If a module
cannot be read and approved in one go, split it (MOD-1, DIA-4).

## Facets

- `loop` — from a change to a merge, with the human only at the module.
