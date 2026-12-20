# Module structure

The standard directory, using the SHT3x driver as the example. Roles in brackets are the `artifacts` keys in module.yaml.

<a id="manifest"></a>
## module.yaml

[manifest] The module's identity card: `id: fw.drv.sht3x`, kind, layer, summary, `provides` (the API), `requires` (`fw.hal.i2c#i2c_bus as bus`), `implements` (`fw.iface.env_sensor#env_sensor`), artifact globs and verify envs. Always hashed.

<a id="header"></a>
## include/sht3x.h

[include] The ICD in code: `sht3x_t`, `sht3x_init(dev, bus, addr)`, `sht3x_measure(dev, &reading)`, status enum. The only file a consumer includes.

<a id="reqs"></a>
## requirements.yaml

[requirements] `SHT3X-REQ-001 Soft reset on init`, `...-REQ-004 Reject reads with bad CRC`, each traced to a product requirement where one exists.

<a id="src"></a>
## src/sht3x.c

[source] The implementation; talks to hardware only through the injected `i2c_bus`. Next to it, `module.cmake` [build] defines the one library target `fw_drv_sht3x` and calls `fw_require()` for its interfaces.

<a id="plan"></a>
## testplan.yaml

[testplan] Every case with env, file, function and the requirements it verifies — host cases and the `hw:devkit-a` sanity case.

<a id="tests"></a>
## test/host/ and test/hw/

[tests] `test/host/test_sht3x.c` prints `DEVKIT-TC SHT3X-TC-001 PASS` lines. `test/hw/README.md` is the written procedure for on-target attestation.

<a id="fakes"></a>
## fakes/

[fakes] Stand-ins this module provides for its own consumers, e.g. a fake SHT3x that returns scripted temperatures, so the alarm logic can be tested without the driver.

<a id="readme"></a>
## <module-name>.md

[docs] The module doc, named after the module (DOC-12; repo roots keep README.md). What the part is, wiring notes, timing, known limits. Short; the facets carry the flows.

<a id="facets"></a>
## facets/*.facet.yaml

[facets] Authored views: the measurement runtime flow, the init state machine. Hashed with the code, so a stale diagram shows as a changed block.

<a id="lock"></a>
## module.lock.json

Every file above with its sha256, the module hash and the closure hash (this module plus `fw.hal.i2c` and `fw.iface.env_sensor`). The module's identity — there is no version number.

<a id="traveler"></a>
## traveler.json

Verification records per env (`host`, `hw:devkit-a`) bound to a closure hash, and human approvals bound to block hashes. Like a manufacturing traveler: it goes wherever the part goes.

<a id="real"></a>
## Reference example

Open the actual SHT3x driver module. Its anatomy, requirements and tests facets are derived from the files described here.
