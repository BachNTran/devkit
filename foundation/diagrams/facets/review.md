# Approve the block

The developer reviews blocks, not diffs. An agent's edit re-opens exactly the blocks it touched; only a human closes them.

<a id="edit"></a>
## Agent edits facet

Through the MCP `upsert facet` tool or by editing `facets/*.facet.yaml` alongside the code change. Example — adds a "CRC check" step to the SHT3x runtime flow.

<a id="hash"></a>
## Node hash recomputed

sha256 (first 16 hex) of the node's kind, label, detail, module, facet, source, group, plus its sorted outgoing edges. Moving a block on the canvas does not change it; changing what it says does.

<a id="compare"></a>
## Approval match check

Looks up `facet:<facetId>#<nodeId>` in the module's traveler approvals.

<a id="approved"></a>
## approved

Same hash as approved. Nothing to review.

<a id="changed"></a>
## changed / new

`changed` if an older approval exists, `new` if none. The canvas highlights it; the side panel shows the previous approved text when available.

<a id="inspect"></a>
## Human inspects block

Reads the block, its edges and its `source` files. Asks in the work item's thread if something is unclear, rather than approving to clear the highlight.

<a id="approve"></a>
## Human approves

In the viewer (or `devkit approve <module> --node <facet>#<node>`). One block, or the whole module at once.

<a id="record"></a>
## Recorded in traveler

`{ scope: facet:runtime#crc, hash, by: human, at }` appended to `traveler.json` by the write layer.

<a id="reject"></a>
## Reply in thread

The block stays `changed`. The human writes what is wrong in the work item's thread; the orchestrator routes it back to the worker agent.

<a id="rule"></a>
## Only humans approve

The MCP server has no approve tool, and the write layer refuses an approval whose `by` is not a human session. An agent that could approve its own work would make the review state meaningless.
