# How a host test build finds its dependencies

The SHT3x host tests, from `devkit verify` to result lines. Modules are located by id, so the same build works wherever the directories are copied.

<a id="verify"></a>
## devkit verify --env host

The engine runs the env's `run` command from `module.yaml` in the module directory and captures stdout.

<a id="cfg"></a>
## cmake configure test/host

`cmake -S test/host -B build/host`. `build/` is never hashed. The test project sets `FW_MODULE_PATH` to the workspace's firmware repo roots unless the caller overrides it.

<a id="path"></a>
## FW_MODULE_PATH

A list of directories searched recursively for `module.yaml` files. The index maps module id → directory. Duplicate ids are warned about; first one wins.

<a id="self"></a>
## fw_require(fw.drv.sht3x)

Includes the module's own `module.cmake`, which declares `fw_drv_sht3x` and in turn requires what the manifest requires.

<a id="req"></a>
## fw_require(fw.hal.i2c)

Pulls in the interface target and the fake bus. Each module is included once, however many modules require it.

<a id="kit"></a>
## fw.testkit

Provides `fw_modules.cmake` (the resolver), `fw_strict()`, `fw_add_host_test()`, and the `devkit_test.h` runner.

<a id="exe"></a>
## Build test executable

`fw_add_host_test(test_sht3x SOURCES test_sht3x.c LINK fw_drv_sht3x <fake bus target>)` — links the module under test, the fakes of what it requires, and the test kit. Nothing else.

<a id="run"></a>
## ctest runs it

Non-zero exit on any failed case, so ctest and CI see failure without knowing about Dev Kit.

<a id="lines"></a>
## DEVKIT-TC lines

`DEVKIT-TC SHT3X-TC-001 PASS` … The engine matches them to `testplan.yaml`; a planned case with no line is `not-run` and fails the env.

<a id="trav"></a>
## Traveler record

Result + per-case results bound to the closure hash of `fw.drv.sht3x`.

<a id="gap"></a>
## Not in the hash yet

The compiler, its version and the flags are not part of the closure. A toolchain upgrade does not mark anything stale. See `foundation.testing#no-retest`.
