# Version increment rules

Patch on every change, minor at a checkpoint, major for a breaking change.

<a id="change"></a>
## A change is committed

Any committed change to a repo (VER-2).

<a id="breaking"></a>
## Breaking change check

Does an existing workspace stop working: a file format, the engine HTTP API or an MCP tool changes incompatibly (VER-4)?

<a id="checkpoint"></a>
## Checkpoint check

A release is released, or a handoff checkpoint is checked and worth stopping at (VER-3).

<a id="major"></a>
## MAJOR+1, rest 0

Major change: MINOR and PATCH reset to 0.

<a id="minor"></a>
## MINOR+1, PATCH 0

Checkpoint: PATCH resets to 0.

<a id="patch"></a>
## PATCH+1

Every other change. Each number is a u16, 0–65535 (VER-1).
