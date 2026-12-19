# Dev Kit architecture diagrams

Dark-theme diagrams, each as an editable draw.io file plus an SVG export.

| Diagram | Files | Shows |
|---|---|---|
| Dev Kit — how every piece strings together | `devkit-architecture.drawio` / `.svg` | people and agents, the engine (front doors, read-only core, write layer), the web viewer, and the workspace of plain files in git |
| A module, its hash, and the no-retest rule | `module-trust-loop.drawio` / `.svg` | one module directory, file -> module -> closure hash, the verified/stale decision, block review, and portability |
| How the dev kit works, end to end | `devkit-flow.drawio` / `.svg` | install and hosting, the import order (dev kit, core, projects), the work each repo keeps, the offline static package, and agents working through the hub and engine |

## Open and edit

Open a `.drawio` file in app.diagrams.net (File > Open from > Device) or the draw.io desktop app. Edges are real connectors attached to their boxes, and containers are swimlanes, so boxes move with their edges. The `.svg` files are self-contained and open in any browser.

## Regenerate

```
python3 gen.py        # rewrites all four diagram files from the data in gen.py
python3 verify.py     # checks the .drawio files and renders preview/*.png (Playwright + Chrome)
```

`gen.py` defines each diagram once as data (nodes, edges, waypoints) and emits both formats from it, so geometry and colours match. Edit `gen.py`, not the output files, if you want changes to survive regeneration.
