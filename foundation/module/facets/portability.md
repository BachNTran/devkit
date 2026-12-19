# Moving a module to another product

Copy the directory and its interface modules, wire it in the new composition root, and keep the host verification you already earned.

<a id="start"></a>
## New product needs SHT3x

A second product — say a greenhouse logger on a different carrier board — wants the same sensor.

<a id="copy"></a>
## Copy module directory

Copy `drv/sht3x/` as is: code, tests, fakes, requirements, facets, lock and traveler. Do not rename, do not edit — an edit changes the hash and throws away the trust you are carrying.

<a id="prereq"></a>
## Copy required interfaces

Every module named in `requires` / `implements` comes too: `fw.hal.i2c` (the bus interface) and `fw.iface.env_sensor`. Interfaces only — never the old product's concrete I2C port.

<a id="add"></a>
## Add to new workspace

Place them under the new workspace's repos. The engine resolves `fw.hal.i2c#i2c_bus` by module id, not by path, so the location is free.

<a id="wire"></a>
## Composer wires interfaces

The new product's composition root creates its own concrete `i2c_bus` for its MCU and board and passes it to `sht3x_init`. That wiring lives in the product, not in the driver.

<a id="same"></a>
## Hash comparison

The engine recomputes the module and closure hashes in the new workspace.

<a id="host"></a>
## Host verification carries

Same closure, so the `host` record in the traveler still applies. No re-run needed — the module arrives already verified on the host.

<a id="edited"></a>
## Edited — re-verify all

Somebody changed a file on the way over. Everything is `stale`; this is now a fork with its own history. Prefer fixing upstream and copying again.

<a id="hwnew"></a>
## New hardware env

The new board needs its own `hw:<board>` entry in the module's verify list. That edits `module.yaml`, which changes the hash — the honest consequence: a new environment is a new claim.

<a id="unverified"></a>
## Unverified on new board

Shows `unverified` for that env (module status `partial`) until someone runs or attests the on-target sanity procedure on the new board.

<a id="limit"></a>
## Open question

Adding a verify env changes the manifest and so the hash, which also invalidates the host record. Keeping verify envs outside the hashed manifest (e.g. in the product) would avoid that. Undecided — see devkit/foundation/NOTES.md.
