# Hash, traveler, no re-test

How the engine decides whether a module is still verified — and how one changed interface ripples to everything built on it.

<a id="files"></a>
## Artifact files

Every file matched by the manifest's `artifacts` globs, plus `module.yaml` itself. Excluded: child modules, `build/`, the lock and the traveler.

<a id="fhash"></a>
## File hashes

sha256 of each file's bytes. A whitespace change is a change — deliberate, so nobody argues about what "equivalent" means.

<a id="mhash"></a>
## Module hash

sha256 over the lines `<path>\t<sha256>` sorted by path. Same files, same hash, on any machine.

<a id="closure"></a>
## Closure hash

sha256 of the module hash plus the closure of every module it `requires` or `implements`, sorted by id. This is what a test result is really about — the code **and** the contracts it was compiled against.

<a id="record"></a>
## Latest traveler record

The newest record for this env in `traveler.json`, holding the closure it was run against.

<a id="skip"></a>
## Verified — skip tests

The tests already ran against exactly this closure and passed. Running them again proves nothing new; spend the time elsewhere. This keeps the feedback loop short as the workspace grows.

<a id="stale"></a>
## Stale — re-run env

The module shows `stale` on every canvas until `devkit verify` runs this env again. Manual hardware envs need a fresh attestation.

<a id="newrec"></a>
## New record written

Pass or fail, bound to the new closure. A fail shows `failed`, not `stale` — the difference between "not checked" and "checked and broken".

<a id="iface"></a>
## i2c_bus interface edited

Say a field is added to the `i2c_bus_t` struct. Its module hash changes, so its closure changes.

<a id="dependants"></a>
## Dependants go stale

`fw.drv.sht3x` requires it, so its closure changes; `thermo.app.main` composes the driver, so its closure changes too. Modules that do not depend on `i2c_bus` (the LED driver, the scheduler) stay verified — the cost of the change is exactly its reach.
