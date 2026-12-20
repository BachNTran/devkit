# Writing docs

Docs are markdown files. Each one sits at the scope it describes and opens
with a picture, because a diagram is fast to read and text is slow.

## Which doc at which scope

| scope | file | holds | not here |
|---|---|---|---|
| workspace | `README.md` at the root | what is in the workspace, where to start, the tiers | rules, module internals |
| tier repo (dev kit, core, project) | `<repo>/README.md` | what this repo holds, its children, how to build and test it | a child's internals: link the child |
| module | `<module>/<module-name>.md` (DOC-12) | what it is for, its interface, how to test it, its facets | rules that apply to every module |
| standard | `foundation/<standard>/<standard>.md` (DOC-12) | numbered rules with the reason for each | examples longer than a few lines |
| open issues | `NOTES.md` beside the module doc | deviations, gaps, known problems | decisions already made: move them into a rule |
| session handoff | `handoff/` at the root | status and history for the next session | anything a later session must follow: put it in a standard |

## Rules

**DOC-1 — Docs are markdown files.** Prose lives in `.md` files listed under
`artifacts.docs`. The docs view shows those files and nothing else. A facet
`detail` or a manifest `description` stays short (DIA-3) and links to the
markdown instead of repeating it.

**DOC-2 — One doc, one scope.** A doc describes its own module or repo. For
anything inside a child, link to the child's doc. For a rule, cite its id
(`LAY-3`) instead of restating it. Each fact has exactly one home, so a change
is made once.

**DOC-3 — Diagram first.** Put a diagram near the top when the doc explains
structure, flow or relationships. Use a draw.io-style SVG embedded in the
markdown (`![Tiers](tiers.svg)`), with its editable `.drawio` source beside it.
Generate both from one definition when you can (see
`devkit/docs/architecture/gen.py`). Never ship only a bitmap.

**DOC-4 — Short text, answer first.** Open with one or two sentences on what
it is. Then a table or bullets. Put long reasons and history at the end or in
`NOTES.md`. No preamble and no restating the title.

**DOC-5 — Write for the scope's reader.** A repo README is read by someone
deciding whether to open it; a module doc (DOC-12) by someone about to change it; a
standard by someone checking their work against it. Say what that reader needs
and stop.

**DOC-6 — A doc that no longer matches the files is a bug.** When a change
makes a doc wrong, fix the doc in the same change.

**DOC-7 — A block's text lives in markdown.** What you read when you click
a block is a section of a markdown file, not text in the facet: the facet holds
structure (ids, kinds, labels, links), `doc: facets/<facet>.md#<node>` points
at the words. A module block shows that module's doc (DOC-12). Owner, 2026-12-19:
"when I click on it and it displays some text, that should be from the
markdown document".

**DOC-8 — A block's popup shows its text, the rest on demand.** Clicking a
block shows the label and its markdown text; ids, hashes, files, links into
other views and review state sit behind a "Details" fold. (WI-0023.) Owner,
2026-12-19: "the docs pop up for the block shows too much information".

**DOC-9 — The hub shows the repo's own docs, arranged, not new copies.** Block
text points into docs that already live in the repo (READMEs, `docs/*.md`) with
`doc:`. Bringing a repo into Dev Kit means mapping and lightly rearranging its
existing docs to fit the flows, not having an LLM generate a parallel set. The
owner controls what is shown and in what order. Owner, 2026-12-19: "ensuring the
docs are not LLM one-off generation but rather already exist in repo".

**DOC-10 — Canvas for modules, SVG for everything else.** Draw it on the hub
canvas (a facet) when its blocks are modules, steps or interfaces that get
reviewed, drilled into or linked: those are hashed and approved. Draw a
draw.io-style SVG in the markdown when it explains a concept, outside context or
history that does not map to modules, and when it must read well outside the hub
(GitHub, offline). Owner asked 2026-12-19: "when do we draw drawio svg in
markdown and when we draw in hub canvas".


**DOC-11 — Professional names.** Titles, headings, diagram labels, rule names
and file names use the established engineering term (change impact analysis,
regression, integration test, composition root), not a casual question or
plain-talk phrase. Body text stays plain and short; names are precise.
Owner, 2026-12-20: "why you name stuff like a 10yo".

**DOC-12 — A module's doc is named after the module.** A module's main doc is
`<module-name>.md` (for example `sht3x.md`), not `README.md`, so a search for a
doc by name finds it directly. Supersedes the `<module>/README.md` row of the
scope table above (WAY-13). Repo and workspace roots keep `README.md`, which
hosting sites show by default. Owner, 2026-12-20 (hub chat): "we never name module readme.md as
readme.md but rather the <modulename>.md directly. so when I search docs is
easier".

**DOC-13 — Block doc depth is a setting, applied consistently.** How much a
diagram block's doc says (none, a line, a full section with exits and errors) is
one setting with a dev kit default (a full section for module, interface and
decision blocks; a line for routine steps). A core or project may override it
for its scope; every module in that scope then follows the same depth, so all
future modules look alike. Owner, 2026-12-20 (hub chat): "I don't mind it creates those. just that we need
to be consistent for all future modules". Replaces the earlier wording of this
rule (WAY-13). The setting is `doc_depth` (SPEC §2.7): `standard` is the
default above, `none`, `line` or `section` one depth for every block; `devkit
validate` gives the info `doc-depth` for each facet whose blocks differ (WI-0070).

**DOC-14 — The docs are a structured, owner-arranged wiki.** The docs of a
workspace form one tree the owner arranges: groups of any depth (for example a
project's *Development* group holding tools, work environment, build, flash and
test), with the order and layout he prefers. Agents read and write docs through
the same structure, so the owner and the agents share one mental model. Owner, 2026-12-20 (hub chat): "I
have ability to edit and structure the documentations wiki-ish … I find most of
time I have hard time sync mental model with agents".

**DOC-15 — Docs explain, code is linked, not copied.** A doc says what a module
is for, how it fits (layer, interfaces, who uses it), the design decisions and
how to use it. It does not paste the implementation and narrate it: it links to
the source lines. Code in a doc is only a short usage example of the
interface. Owner, 2026-12-20 (hub chat): "you write code in docs and explain it and call it docs?".

**DOC-16 — Related docs are one click away.** Every doc shows its neighbours as
a small local graph (links, the module's layer, parent, interfaces it uses and
modules that use it), like a note graph. Owner, 2026-12-20 (hub chat): "I want related docs (like a local
graph like obsidian) … I should see layer so easy to navigate".

## Facets

- `scope` — which doc goes where, and what each holds.
