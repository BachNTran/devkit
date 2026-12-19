# Items, releases and the lock

Scope is decided once, before work starts. Everything after the lock is execution; anything new waits for the next release.

<a id="plan"></a>
## Release in planning

Items are added and removed freely. No work starts on them yet.

<a id="lock"></a>
## Lock scope

Human decision. `status: locked`, `locked_at`, `scope_hash` = sha256 of the sorted item ids joined by newlines. The engine re-checks the hash on every load.

<a id="run"></a>
## Release in progress

Worker agents are on the items. The item list is frozen; the engine reports `release-scope-changed` if it differs from `scope_hash`.

<a id="scope"></a>
## Scope change request

A new feature, a "while you're there" change, a request from a field test.

<a id="next"></a>
## File in next release

The orchestrator files a new item in the next release still in `planning` and says so in the thread where it was asked. The locked release is untouched.

<a id="released"></a>
## Released

All items `done`, all touched modules `verified` and approved. Only now is it tagged and shipped.

<a id="progress"></a>
## in_progress

One worker agent, one thread.

<a id="blocked"></a>
## blocked

Waiting on hardware, a person or another item — named in the thread.

<a id="review"></a>
## review

Verify passed; blocks are `changed` and waiting for the human.

<a id="done"></a>
## done

A human approved. The item is closed.
