# Working here

How people and agents work in a workspace, and where an owner's instruction
goes so it outlives the session that heard it.

## Rules

**WAY-1 — Instructions are recorded in the foundation.**
When the owner says how something should be done (a rule, a preference, a
reminder about what to look for), write it into the foundation standard it
belongs to, as a numbered rule with its reason, in the same session. Agent
memory, chat history and `handoff/` are not where rules live: the next session
may never see them.

**WAY-2 — Narrowest valid scope.** A rule for every project
goes in the dev kit's `foundation/`. A rule for one core or one project goes in
that repo, as a foundation-layer standard of its own (LAY-8). If no standard
fits, add one, with a `module.yaml`, a doc named after it (DOC-12) and a facet.

**WAY-3 — Rule location notice.** After writing a rule, tell the owner the rule
id and file in one line, so they can check the wording.

**WAY-4 — Validation before completion.** Run the tests, `devkit
validate`, rebuild the viewer and look at the result. A check that could not
run makes the work partial, and the report says so.

**WAY-5 — Only a human approves.** Agents never record an approval
(MOD-10, DIA-6).

**WAY-6 — Planned work.** Changes belong to a work item in a release whose
scope is locked first (`foundation.work`).

**WAY-7 — Concise responses.** Answer first, in a few lines; detail on request.

**WAY-8 — Generated files are never hand-edited.** `module.lock.json` and
`traveler.json` come from the engine only (MOD-3, MOD-7).

**WAY-9 — Feedback lives in the repo it concerns.** Feedback on a block or
module is written to that module's `feedback.yaml`, in its own repo, not to a
side store and not to an agent's inbox. It is feedback, not a work item or an
order: an agent finds it through the engine (`devkit_feedback_list`), acts on
it inside planned work, and marks it resolved with a note saying what changed.

**WAY-10 — The lead directs, agents build.** In a session with the owner, the
lead session plans, discusses and decides; building, testing and fixing go to
agents (warm ones reused when they have the context, cheapest model that fits,
briefs kept short to save tokens). The lead stays free to talk, checks each
agent's result, and reports in a few lines. Owner, 2026-12-19: "you off load work
to agents … so we are hands free to keep planning and discussing".

**WAY-11 — The hub is the primary interface; static files are the fallback.** Day to
day, work happens through the hub (the web viewer) with agents running in the
background and a live chat. Without the hub, every repo (dev kit, core,
project) can generate its own static package of the same pages, browsable
offline: `devkit site <repo>` writes it to `<repo>/build/site/index.html`
(SPEC §5.1). (WI-0017, WI-0018.)

**WAY-12 — Owner instructions are recorded with ids.** From
2026-12-19 on, every instruction the owner gives that applies to how Dev Kit
works is recorded in the foundation as a numbered rule (`<PREFIX>-<n>`), with
the date and the owner's words, so it can be cited by id. Remembering it in an
agent's memory is not enough. Owner: "whatever I say here on, if applicable,
becomes part of Dev Kit, record instructions and rules, tag with ID".

**WAY-13 — Conflicts are resolved in writing.** When a new instruction
conflicts with a recorded rule, say so before acting, ask the owner which wins
if it is not obvious, and record the outcome in both places: the winning rule
says what it replaces, the old one is marked `superseded by <id>`. Never change
a rule silently.

**WAY-14 — Feedback classification by subject.** Feedback about the tool (the
engine, the viewer, the rules) goes to the dev kit as a work item. Feedback
about a diagram or a doc goes to that module's `feedback.yaml` (WAY-9).
Diagram and doc authors may draw any diagram for their project; the dev kit only
renders and checks it and does not need to understand it.

**WAY-15 — The director chooses what to install and import.** Installing the
dev kit, a core platform or a project repo, and importing any of them into the
hub, is the director's choice for the work at hand: none is required and there
is no fixed order. A core platform stays optional (LAY-11). Supersedes the
"import the dev kit first, then core, then projects" order in the dev kit
README. Owner, 2026-12-19: "director may or may not install repo".

**WAY-16 — Design review by the strongest model.** At each checkpoint a
review by the strongest model (Fable) checks the dev kit against its design:
modules stay small and loosely coupled, talk only through their interfaces, and
the code is modern and robust. It ends in a cleanup plan the agents carry out.
Formal proof is used only where it earns its cost (TST-11), not everywhere.
Owner, 2026-12-19: "have a fable do review and cleanup, against my requirement
of modularization and non coupling … not all need formal".

**WAY-17 — Generalize, never ad hoc.** Every owner request becomes a general
dev kit feature that works for any project and any content, configured by the
content, never a one-off for the case at hand. Owner, 2026-12-20 (hub chat): "when I say those, I don't
want adhoc, I want it to be generalize as a framework … you can use this devkit
for any project".

**WAY-18 — The dev kit is developed like any software.** Changes to the dev kit
(engine, viewer, foundation) are made, tested, versioned and released in its
own repository and pushed, the same flow as any project's code. Owner, 2026-12-20 (hub chat): "the content
of dev kit can be updated and push to dev kit (same flow as sw dev)".

**WAY-19 — Short, formatted replies everywhere.** Replies to the owner, in chat
and in the hub, are short and laid out to scan: a one-line answer, then a short
list or table; never a block of plain text. Owner, 2026-12-20 (hub chat): "I need caveman, short response
… organize and display your response well too. can't just dump bunch of text in
a box".

**WAY-20 — Every merge is deployed.** After each change lands on the main
branch, the hub is rebuilt and restarted, so the owner only refreshes the page
to see the latest dev kit; data changes (work, releases, versions) appear live
without a refresh. Only a committed build that passed its checks is deployed; an
agent never deploys work in progress (owner, 2026-12-20: "what I see here has
major layout issue"). Review and deploy is a job like any other: the director assigns it to
the cheapest agent that can do it (screenshots, checks, then deploy); the owner
is not asked to look first (owner, 2026-12-20: "you review and deploy … I meant
that is a job should be done, you decide who doing it, cost least token"). Owner, 2026-12-20 (hub chat): "release schedule goes as you
merged and deploy so I only need to refresh?".

**WAY-21 — Questions to the owner go to the hub.** Every question, approval or
decision that waits on the owner is asked in the hub (director chat and the
attention queue), never only in a terminal session he may not be watching.
Blocked work says what it waits on, in the same place. Owner, 2026-12-20 (hub chat): "you have some
question: suggest you ask me here? I have no idea some work got blocked … you
asked me on main session and I did not know it exist".

**WAY-22 — A cheap watchdog keeps autopilot going.** While autopilot runs, a
watchdog on the cheapest model checks every 30 minutes, from a small state file
(run status, waiting items, usage limits), whether there is work the director
can do now. Only then does it wake the director, with a short note of what to
resume, so the director never re-reads its whole context just to find out
nothing changed. Part of the dev kit, for any project. Owner, 2026-12-20 (hub
chat): "autopilot comes with a haiku agent check periodically every 30 minutes
to kick this session back, use least token … while not trigger director whole
context re-read". How: `devkit autopilot state` writes the state file
(`<records dir>/autopilot/state.json`); `tools/watchdog.sh` reads only that
file and prints `wake: <reason>` when an answer arrived, an agent finished or the
run went stale. It needs no model at all, which is cheaper still than the
cheapest one. A session runs `tools/watchdog.sh --every 30` as a
background task and resumes from the wake line and the state file (SPEC §4.11,
WI-0074).


**WAY-23 — Approval needs the hub and a passcode.** A human approves only by a
click on the hub after entering a passcode; no agent, MCP tool, CLI or API call
without that passcode can approve or revoke. The owner sets the passcode once in
the browser the first time he approves; only its salted hash is kept, in the data
directory outside the repo. Owner, 2026-12-20: "Hub + login" (answer to Q-16).

## Facets

- `capture` — from "the owner said" to a numbered rule in the right place.
