# Module development workflow

Need to reusable module. Each step leaves an artifact in the module directory; failures loop back to the implementation, never around the tests.

<a id="need"></a>
## A need

Comes from a work item, usually from a product requirement ("alarm when T > 30 °C") or a platform gap ("we have no SHT3x driver"). Decide the module's boundary and layer first; create the directory and a `module.yaml` with `id`, `kind`, `layer`, `summary`.

<a id="req"></a>
## Write requirements

`requirements.yaml` — numbered `shall` statements (`SHT3X-REQ-001`), each with a `parent` when it refines a product requirement. Small and testable: one behaviour per requirement.

<a id="iface"></a>
## Define the interface

`provides` in `module.yaml` plus the public header (`include/sht3x.h`). This is the ICD: types, operations, status codes, ownership of buffers. Consumers will depend on this and nothing else.

<a id="requires"></a>
## Declare what it requires

`requires` entries naming **interfaces**, e.g. `fw.hal.i2c#i2c_bus as bus`. Never a concrete port. The interface module becomes a prerequisite that travels with this module.

<a id="fakes"></a>
## Write or reuse fakes

`fakes/` — a recording, scriptable stand-in for each required interface (a fake I2C bus that logs writes and returns scripted reads). Often the interface module already ships one; reuse it.

<a id="plan"></a>
## Write the test plan

`testplan.yaml` — one entry per case: id, env, kind, file, function, `verifies` requirement ids, setup and checks. Every requirement gets at least one case.

<a id="tests"></a>
## Write host tests

`test/host/` — test code that prints `DEVKIT-TC <ID> PASS|FAIL` per case. Written before or alongside the implementation, against the fakes, so they fail first.

<a id="impl"></a>
## Implement

`src/` — the code, normally written by a worker agent from the requirements, interface and facets the human approved. Authored facets (runtime flow, states) are updated in `facets/` in the same change.

<a id="vhost"></a>
## Verify on host

`devkit verify --env host` builds and runs the host tests. All cases must pass. A failure goes back to Implement — never edit the test plan to make a failure go away without a human decision in the thread.

<a id="hw"></a>
## Hardware involvement

Drivers and ports do; interfaces, pure logic and standards do not. If the module has `hw:*` verify envs, they must be run before it counts as verified.

<a id="vtarget"></a>
## Verify on target

`hw:<board>` env per carrier board: an automated runner, or a manual attestation that follows `test/hw/README.md` and records who did it and what was observed.

<a id="lock"></a>
## Lock hashes

`module.lock.json` — every artifact file with its sha256, the module hash and the closure hash. Written by `devkit lock`; committed.

<a id="traveler"></a>
## Traveler records result

`traveler.json` — one record per env with result, per-case results, who/when, and the closure hash it was run against. This is the module's verification history.

<a id="approve"></a>
## Human approves blocks

The developer reviews every block marked new or changed and approves it. Approval is stored with the hash, so a later edit re-opens exactly that block.

<a id="reusable"></a>
## Module is reusable

Verified, approved, and content-addressed. Any product can now pick it up by copying the directory and its interface modules — see the `portability` facet.
