# Navigation

From a tap on a block to the next diagram, and how the URL hash keeps up.

<a id="dbl"></a>
## Second tap within 350 ms?

Double-click / double-tap on a drillable block navigates directly. A single tap only selects.

<a id="insp"></a>
## Inspector opens

Phone: bottom sheet at ~46 %; the canvas pans so the node stays visible above it.

<a id="nav"></a>
## navigate(module, facet)

Resolves the facet (`node.facet`, else the module's `defaultFacet`, else the first facet) and writes `location.hash`.

<a id="hash"></a>
## #<module>--<facet>

Plain ASCII slug: every char outside [a-z0-9] becomes `-`. A lookup table maps slugs back to views.

<a id="cached"></a>
## Layout cached?

Keyed by (model version, module, facet, direction, compact).

<a id="elk"></a>
## ELK layered layout

Hierarchical (`INCLUDE_CHILDREN`), groups as compound parents. Authored `layout` positions win. Phones re-run with DOWN when the result is wider than 2.2x the viewport.

<a id="fit"></a>
## Fit view (animated)

Fits the whole facet when readable; otherwise frames the start of the flow at a readable zoom.
