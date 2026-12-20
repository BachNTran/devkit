# Planned work and releases

Agents can produce code faster than a human can keep track of it. The answer
is not to slow the agents down but to make every change land in a planned,
bounded place: a **work item** inside a **release**. The files live in
`work/items/` and `work/releases/` of the repo they are about, or of the
workspace root for director-level work (WRK-13; formats in SPEC §4, §4.1).

## Rules

**WRK-1 — Every change has a work item.** Title, type (feature / bug /
chore), owner, the module ids it `touches`, a summary, and a `thread`. No item,
no commit.

**WRK-2 — One thread per item, one agent per item.** The thread is the only
place questions and decisions about that change are recorded. Each item is
worked by its own worker agent, so context does not bleed between changes.

**WRK-3 — Items belong to a release.** An item that is `in_progress`,
`review` or `done` must belong to a release that is not in `planning`. Its
`release` field and the release's `items` list must agree.

**WRK-4 — Lock scope before work starts.** A release moves
`planning → locked → in_progress → released`. Locking records `scope_hash`
(sha256 of the sorted item ids, joined by newlines) and `locked_at`. After
that, changing the item list is the error `release-scope-changed`.

**WRK-5 — New scope goes to the next release.** Mid-release requests are
filed as items in the next release that is still `planning` (create one if
none exists). The orchestrator says so in the thread where the request was
made: "R-0.2.0 is locked; filed as WI-0009 in R-0.3.0". Bug fixes for items in
the current release are not new scope — they reopen the item.

**WRK-6 — Nothing is committed or released outside a locked release.** A
commit names its work item; a work item names its release. A release is
`released` only when all its items are `done` and every module they touch is
`verified` and approved.

**WRK-7 — The orchestrator routes, the human decides.** The master
orchestrator is one LLM session with cross-project context. It assigns items
to worker agents, receives their questions, and posts each question in the
right item's thread with enough context to answer it there. It answers
questions itself only when the answer is already decided in writing (a
standard, an earlier decision). It never approves and never changes a locked
scope.

**WRK-8 — Questions are explicit and open until answered.** A thread entry of
kind `question` with `open: true` blocks nothing else but is shown to the human
as pending. An `answer` closes it; if it changes behaviour, the agent records
a `decision` entry so the reasoning survives the session.

**WRK-9 — Blocked is an explicit status.** An item waiting on hardware, a
person or another item is `blocked`, with a thread note saying on what.

**WRK-10 — Items are grouped by topic; one item may span repos.** An item
names its `topic` (a flow or theme, e.g. `point-and-tell`); the work view groups
items by topic. An item may touch modules in several repos; its diagram shows
every repo and module it touches. (Topic field and diagram: WI-0011.)

**WRK-11 — Reports persist in the item thread.** A worker reports in its item's thread;
the orchestrator rolls threads up per topic to the hub (the viewer): what is in
progress, by whom, last report, open questions with their context. Every file
an agent creates or changes is listed in the item thread, so the owner can find
it after being away. Nothing lives only in a chat. (WI-0012, WI-0013.)

**WRK-12 — Contextual work requests.** The owner can point at a block, a module or an
empty spot on the canvas and tell an agent what to do there in a sentence. That
becomes a work item bound to that place (or an entry on an open item for it).
The owner sets the structure; the agent fills in content and tidies it; the
result comes back as changed blocks to review. (WI-0010.)

**WRK-13 — Work lives in the repo it is about.** A repo's work items, progress,
reports and saved context live in that repo, so importing a repo brings its
work with it. The dev kit is its own first project: imported into the hub, it
shows its own docs, rules, work items and progress. An item that spans repos
lives in the repo of its topic and lists the others it touches (WRK-10).
A repo's work dir is `work:` in its root module.yaml, else `<repo>/work/`; the
engine merges every repo's work and the workspace `work/` into one set with
workspace-wide unique ids, each item tagged with its `repo` (SPEC §4.1,
WI-0033).

## Item status

| status | meaning |
|---|---|
| planned | in a release, not started |
| in_progress | a worker agent is on it |
| blocked | waiting on something named in the thread |
| review | agent done, `devkit verify` passed, waiting for human approval |
| done | approved by a human; touched modules verified |

## Facets

- `flow` — the item lifecycle and the release lock rule.
- `routing` — one thread per item: who talks to whom.
- `release-routine` — from a locked scope to one release report (TST-12):
  what runs, what is skipped and why, who attests; `devkit report <release>`.

**WRK-14 — The hub shows live agent status.** The dev kit's web shows, live,
every agent working on the workspace: its role, the work item and release it is
on, what it is doing now, when it last reported, and whether it is running,
waiting or done; and which release is being worked on. Agents (and the director
for them) post status through the engine (`devkit agent`, MCP, HTTP); status is
runtime data, never hashed. Owner, 2026-12-19: "i need live status of the agents
on dev kit web too, and work items and release worked on".

**WRK-15 — Attention queue.** One side panel lists everything that needs the
owner (approvals, questions, decisions to confirm, blocked items, feedback),
ranked by urgency and impact, grouped by topic (not by repo). It replaces
scattered buttons. Generic: ranks any item kind any project defines. Owner, 2026-12-20 (hub chat): "viewable
in side panel with ranking and require my attention, group by project (not repo
but more like topic)".

**WRK-16 — Review backlog.** Work done that the owner has not looked at yet is
kept as a backlog until he marks it seen: each entry opens its docs, diagrams
and the associated code. Owner, 2026-12-20 (hub chat): "a backlog of work done that I have not look at (I
want to see docs and stuff and where is the associated code)".

**WRK-17 — Cost analysis.** The hub shows what work costs: per work item,
release, agent and topic (agent tokens and time, and any recorded spend).
Owner, 2026-12-20 (hub chat): "I need cost analysis too". Per work item it also shows performance: a timeline of who worked
on it (director and each agent, with the cost split between them), timestamps,
retries, failures and signs of struggling. Cost is counted from input, output
and cache tokens, priced at the API rate in force at that time, and stored in
the item's own repo (records layer, LAY-12). Owner, 2026-12-20 (hub chat): "cost
for agent to work on work item or if director work on it (split cost) … track
by input cache token, then apply API rate found at the moment".

**WRK-18 — Small releases.** A release holds a few items (at most 4), each small,
so every release diagram stays readable and each release ships quickly. Bigger
requests are split across consecutive releases. Owner, 2026-12-20 (hub chat): "I am not backing down from
assign little items per release".

**WRK-19 — Usage telemetry on the hub.** The hub shows the Claude Code usage of
the server (tokens in, out and cached, per session, agent, work item and
release, and plan limits when they can be read), next to the director chat.
Owner, 2026-12-20 (hub chat): "I also need to see server 'claude code' usage telemetry somewhere in this
chat window".

**WRK-20 — Feedback is traceable.** Every owner note, feedback entry and chat
message links to the work items made from it, and each item links back to its
source; the source shows the items' live status. Feedback never disappears
without an item or a written answer. Owner, 2026-12-20 (hub chat): "feels like my
feedback going in to the void … how do I know what work items created target
what and its progress". An item's `from` names its sources, set by the engine;
an owner chat message with neither an item nor an answer waits in the attention
queue as `unfiled` (SPEC §4, §4.7, WI-0064).
