# Re-test decision rules

The default is to trust an unchanged verification key (closure + env identity). These are the cases that break the default.

<a id="rec"></a>
## Passing record check

The latest record for this env in `traveler.json`. No record, or a failing one, means run it.

<a id="closure"></a>
## Closure change check

Own files, or any module in `requires` / `implements`, transitively. The engine answers this exactly.

<a id="env"></a>
## New hardware env check

A board the module was never run on has no record — `unverified`. A new env is a new claim, not a re-test.

<a id="tool"></a>
## Toolchain change check

New compiler, new flags, new linker script, new vendor SDK. Same source can compile to different behaviour.
The engine sees this when the env declares its identity (SPEC §2.4, MOD-8): `envs:` in the workspace file (e.g. `image: { file: devkit/tools/Dockerfile }`, `toolchain: gcc 12.2`) or `verify[].identity` in the module. A changed identity makes the env `stale`, and the hub and `devkit verify` say which entry changed. An env with no identity declared still relies on this manual call.

<a id="trust"></a>
## Trust the record

Do not run it. The record is about exactly this code against exactly these contracts. Running it again costs time and proves nothing.

<a id="run"></a>
## Run the env

`devkit verify --env <env>`, or a manual attestation for a hardware env.

<a id="record"></a>
## New record

Bound to the current closure. If it fails, it shows `failed` — and the release cannot be closed.

<a id="note"></a>
## Also not covered

Environment drift (a bench power supply, a different sensor batch) is invisible to any hash. That is what periodic on-target sanity is for — schedule it as a work item, do not hide it in CI.
