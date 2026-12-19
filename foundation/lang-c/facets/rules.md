# C rules at a glance

Eleven rules that make a C module injectable, testable on the host, and portable as a directory.

<a id="prefix"></a>
## C-1 Prefix by module

`sht3x_init`, `sht3x_t`, `SHT3X_OK`. Types end in `_t`. One glance tells you which module a symbol belongs to.

<a id="iface"></a>
## C-2 Function-pointer interfaces

An interface is `struct { void *ctx; op1; op2; }`. Consumers hold `const x_t *`. No globals, no weak symbols, no link-time swapping — injection is explicit and visible in the composition root.

<a id="noheap"></a>
## C-3 No dynamic allocation

Caller-owned objects, static storage in the composition root, `_init(obj, deps...)`. Memory use is known at link time.

<a id="status"></a>
## C-4 Status enums

Zero is OK; every failure has a name (`SHT3X_ERR_CRC`). Data goes out through pointers, never encoded in a magic value.

<a id="time"></a>
## C-5 Time is injected

Delays, clocks and logging are interfaces too, so a host test can make 10 seconds pass instantly.

<a id="vendor"></a>
## C-11 Vendor headers in ports

Only `fw.port.*` modules touch the MCU SDK. Everything else compiles on the host unchanged.

<a id="target"></a>
## C-6 One target per module

`module.cmake` defines `fw_drv_sht3x`, strict C11 with warnings as errors, and `fw_require()`s its interfaces.

<a id="lookup"></a>
## C-7 Find modules by id

`fw_require(fw.hal.i2c)` searches `FW_MODULE_PATH` for the module.yaml with that id. No relative paths between modules. The resolver lives in the test kit — open it to see the code.

<a id="tests"></a>
## C-8 Host tests own project

`test/host/CMakeLists.txt` is a standalone CMake project; the verify `run` command builds and runs it with ctest.

<a id="ids"></a>
## C-9/10 Ids and output

Cases are `SHT3X-TC-004`, registered with `FT_CASE`; the runner prints `DEVKIT-TC SHT3X-TC-004 PASS|FAIL` — the line the engine turns into traveler results.
