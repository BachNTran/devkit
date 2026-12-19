# Three levels, inside the module

Each level proves something the one before cannot. Each is a verify env with its own record in the traveler.

<a id="unit"></a>
## Unit tests

Module under test + fakes of everything it requires. Fast (milliseconds), deterministic, run on every change. Proves logic and contract use — for SHT3x, that init writes `0x30A2` and a bad CRC is rejected.

<a id="fake"></a>
## Fake i2c_bus

Stands in for the bus. Records every transaction, returns scripted bytes, can be told to NACK or time out. Owned by the interface module, so every consumer gets the same one.

<a id="kit"></a>
## Test kit

Assertions and the `DEVKIT-TC <ID> PASS|FAIL` reporter shared by all C host tests.

<a id="behave"></a>
## Behavioural tests

The composed product on the host with the world simulated over time. Proves the feature — alarm trips above threshold, clears only after cooling by the hysteresis band, shows fault after three failed reads.

<a id="sim"></a>
## Behavioural simulation

Stands in for the room and the sensor. A temperature profile, noise, a sensor that stops answering at t = 40 s. Owned by the product, because the world is the product's concern.

<a id="hostport"></a>
## Host port

Implements the HAL interfaces on the host so the real drivers run unmodified against the simulation. Stands in for the MCU.

<a id="target"></a>
## On-target sanity

Real MCU, real sensor, real LED, real toolchain. Few cases, chosen to catch what simulation cannot — wrong address, timing, pull-ups, a peripheral clock not enabled.

<a id="attest"></a>
## Run or attest

Automated if a bench runner exists; otherwise a person follows `test/hw/README.md` and records the result (`by: human`). One env per board — `hw:devkit-a` says nothing about `hw:carrier-b`.

<a id="traveler"></a>
## Traveler record per env

Each level's result is recorded separately, bound to the closure hash. A module is `verified` only when every env is.
