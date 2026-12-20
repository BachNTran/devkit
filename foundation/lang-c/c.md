# Rules for C modules

The module philosophy applied to C firmware (C11, freestanding-friendly). The
reference implementation of the build helpers is `fw.testkit`
(`core/testkit/cmake/fw_modules.cmake`).

## Layout

```
drv/sht3x/
  module.yaml        manifest
  module.cmake       build: targets + fw_require()
  include/sht3x.h    public interface — the only header consumers include
  src/sht3x.c        implementation (private headers also in src/)
  requirements.yaml
  testplan.yaml
  test/host/         CMakeLists.txt (test project) + test_*.c
  test/hw/README.md  on-target procedure, if the module touches hardware
  fakes/             stand-ins this module offers its consumers
  facets/            authored views
  sht3x.md           the module doc, named after the module (DOC-12)
```

## Rules

**C-1 — Prefix everything with the module's short name.** Functions, types,
macros and enum values: `sht3x_init`, `sht3x_t`, `SHT3X_OK`. Types end in
`_t`. File names are lower_snake_case.

**C-2 — Interfaces are structs of function pointers plus a context.**

```c
typedef struct i2c_bus {
    void *ctx;
    i2c_status_t (*write)(void *ctx, uint8_t addr, const uint8_t *buf, size_t len);
    i2c_status_t (*read)(void *ctx, uint8_t addr, uint8_t *buf, size_t len);
} i2c_bus_t;
```

Consumers hold a `const i2c_bus_t *`. Implementations (ports, drivers, fakes)
fill the struct. No global "current bus", no weak symbols, no link-time
substitution — the composer passes the pointer in.

**C-3 — No dynamic allocation.** No `malloc`, `free`, VLAs, or recursion of
unbounded depth. Objects are declared by the caller (usually the composition
root, in static storage) and passed by pointer to an `_init` function.
Buffer sizes are compile-time constants in the public header.

**C-4 — Every fallible call returns a status enum.** `typedef enum { SHT3X_OK
= 0, SHT3X_ERR_BUS, SHT3X_ERR_CRC, SHT3X_ERR_TIMEOUT } sht3x_status_t;`. Zero
is success. Results go through out-parameters. Never return a sentinel value
inside the data (no `-999 °C`).

**C-5 — No hidden time or I/O.** Delays, clocks and logging come in through
interfaces like everything else, so host tests control time.

**C-6 — One library target per module.** `module.cmake` defines exactly one
library target named after the module id with dots replaced by underscores
(`fw.drv.sht3x` → `fw_drv_sht3x`), applies `fw_strict()` (C11, `-Wall -Wextra
-Werror -pedantic`), and calls `fw_require()` for every module in its
`requires`/`implements`. Interface-only modules use an `INTERFACE` target.

**C-7 — Dependencies are found by module id, not by path.**
`fw_require(fw.hal.i2c)` searches every directory in `FW_MODULE_PATH` for a
`module.yaml` whose `id:` matches and includes its `module.cmake` once.
Relative paths like `../../hal/i2c` are forbidden: they break the moment the
module is copied (MOD-11).

**C-8 — Host tests are their own CMake project.** `test/host/CMakeLists.txt`
sets `FW_MODULE_PATH` (default: the repo roots of the workspace), requires the
module under test, and adds executables with `fw_add_host_test()`. The verify
`run` command configures and runs exactly that project.

**C-9 — Test-case ids are `<PREFIX>-TC-<nnn>`.** The prefix is the module's
short name in capitals (`SHT3X-TC-004`), matching `testplan.yaml`. Requirement
ids follow the same pattern with `REQ` (`SHT3X-REQ-004`).

**C-10 — One result line per case.** Register cases with
`FT_CASE("SHT3X-TC-004", test_crc_mismatch_rejected)`; the `fw.testkit`
runner prints `DEVKIT-TC SHT3X-TC-004 PASS` or `FAIL` and exits non-zero on any
failure. A case that checks nothing is a FAIL.

**C-11 — No vendor headers outside ports.** Only `fw.port.*` modules include
MCU vendor SDK headers. A driver that includes one is a layer violation
(LAY-3).

## Facets

- `rules` — the rules as blocks.
- `build` — how a module's host test build finds its dependencies.
