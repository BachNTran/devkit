# Who passes what to whom

Boot of the thermo alarm, seen as object wiring. Concrete types appear only in the composition root; everything below it receives interfaces.

<a id="boot"></a>
## main() at boot

Reset handler (target) or the simulator's entry point (host) calls into the composition root.

<a id="root"></a>
## Composition root

The only code that names concrete types. Selects the port at build time (host or MCU), creates objects in static storage, wires them, starts the scheduler.

<a id="port"></a>
## Create I2C port object

A static `i2c_port_t` for this board's I2C peripheral (or `fw.port.host`'s simulated bus). It exposes itself as `const i2c_bus_t *` — function pointers + ctx.

<a id="bus"></a>
## i2c_bus

The contract: `write`, `read`, `write_read`, each taking ctx, address, buffers, timeout and returning `i2c_status_t`. Both the port and the driver agree on this header and nothing else.

<a id="drv"></a>
## SHT3x driver

`sht3x_init(&dev, bus, 0x44)` — receives the bus, never looks one up. Exposes itself as an `env_sensor`.

<a id="led"></a>
## Create RGB LED

The LED driver gets its GPIO/PWM interface the same way and exposes itself as an `indicator`.

<a id="sensor"></a>
## env_sensor

`read(ctx, &reading)` returning temperature, humidity and a status. The monitor knows nothing more about the sensor than this.

<a id="indicator"></a>
## indicator

`set(ctx, state)` with states such as OK, ALARM, FAULT. How that looks (colour, blink) is the LED driver's business.

<a id="monitor"></a>
## Monitor logic

`monitor_init(&mon, sensor, indicator, &config)`. Pure business logic: thresholds, hysteresis, fault counting. Host-tested against fakes of both interfaces.

<a id="sched"></a>
## Scheduler starts

The root registers `monitor_tick` as a periodic task and hands control to the cooperative scheduler. From here on, nobody creates objects.
