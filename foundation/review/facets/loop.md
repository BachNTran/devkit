# From change to merge

Agents carry the pull request; the human approves changed modules by hash, once.

<a id="change"></a>
## Agent changes code

Inside a work item, in as few modules as the change needs.

<a id="hashes"></a>
## Changed modules found

The engine compares hashes. Only modules whose hash changed need review (REV-1).

<a id="verify"></a>
## Closure re-tested

Only the changed modules and what depends on them are re-tested; everything else stays verified (MOD-8, REV-4).

<a id="approve"></a>
## Human approves module?

The human reads the changed module in the hub and approves its new hash. Feedback goes back to the agent instead.

<a id="pr"></a>
## Agent opens PR

The pull request is the agents' tool: an agent opens and checks it (REV-2).

<a id="merge"></a>
## Agent merges

Allowed when every touched module is verified and approved at its new hash. The repo version records the new module hashes (REV-3, VER-2).
