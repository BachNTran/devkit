# Three layers, one direction

What lives in each layer and which way dependencies are allowed to point.

<a id="standards"></a>
## Standards and schemas

How we build. Read by every module, depended on by none at build time. Changes here are reviewed, not tested.

<a id="ifaces"></a>
## Interfaces

`i2c_bus`, `env_sensor`, `indicator`. Small, stable contracts with a fake beside each. The only thing other modules are allowed to require.

<a id="impls"></a>
## Drivers and services

Implement or consume interfaces. Reusable, no mission (LAY-2). Example — the SHT3x driver requires `i2c_bus` and implements `env_sensor`.

<a id="ports"></a>
## Ports

Concrete implementations of HAL interfaces for one execution environment — the host simulator, or one MCU family.

<a id="fw"></a>
## Firmware platform repo

All of the above for this MCU family, plus the scheduler and the test kit.

<a id="logic"></a>
## Business logic

Decides what the device is for — thresholds, hysteresis, fault policy. Sees only interfaces.

<a id="root"></a>
## Composition root

The one place that knows concrete types. Creates ports and drivers for this board and injects them.

<a id="thermo"></a>
## Thermo alarm repo

The product: business logic, composition root, behavioural simulation, product requirements.

<a id="rule"></a>
## Never point up

A platform module that requires a product module is a diagnostic error. If a driver "needs" a product setting, it is a parameter passed in by the composition root.
