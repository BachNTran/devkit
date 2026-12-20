# Documentation placement

Each doc sits at the scope it describes; children and rules are linked, never repeated.

<a id="ws"></a>
## Workspace README

What is in the workspace, where to start, the three tiers. Links each tier repo.

<a id="repo"></a>
## Tier repo README

What the dev kit, core or project holds, its children, how to build and test it.

<a id="mod"></a>
## Module doc (`<module-name>.md`)

What the module is for, its interface, how to test it, its facets. Opens with a diagram when it explains structure (DOC-3).

<a id="std"></a>
## Standard doc (`<standard>.md`)

Numbered rules with the reason for each. Other docs cite the rule id instead of restating it (DOC-2).

<a id="notes"></a>
## NOTES.md

Open issues and deviations beside the module doc. A settled decision moves out of here into a rule.

<a id="svg"></a>
## Diagram SVG + .drawio

Draw.io-style SVG embedded in the markdown, editable source beside it, generated from one definition when possible.
