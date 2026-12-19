# One thread per work item

The human talks to one orchestrator and answers in the item's thread. The orchestrator carries the cross-project context so the human does not have to.

<a id="human"></a>
## Human

Sees a list of open questions, each inside its work item with the context needed to answer it. Answers there. Never has to remember which agent was doing what.

<a id="orch"></a>
## Master orchestrator

One LLM session over all repos. Knows the release, every item's state, the modules' status and the standards. Assigns work, routes questions, answers only what is already decided in writing, never approves.

<a id="mcp"></a>
## MCP server

The orchestrator's and workers' window on the model — modules, facets, status, threads — and their only way to post into a thread.

<a id="t5"></a>
## WI-0005 thread

CRC check on SHT3x reads. Open question from the fw worker: retry once inside the driver, or return the error?

<a id="t6"></a>
## WI-0006 thread

Sensor-fault indication. Question asked and answered — the decision is recorded in the thread.

<a id="t7"></a>
## WI-0007 thread

On-target sanity on DevKit A — blocked, waiting for hardware.

<a id="w-fw"></a>
## fw-worker agent

Works WI-0005 in `core/`. Has only that item's context plus the modules it touches.

<a id="w-app"></a>
## app-worker agent

Works WI-0006 in `projects/thermo-alarm/`. A separate session; it never sees the fw worker's scratch context.

<a id="ctx"></a>
## Cross-project context

Release scope, decisions already made, interface owners, which item touches which module. Kept by the orchestrator so that an answer in WI-0006 that affects `fw.iface.indicator` reaches whoever touches it next.
