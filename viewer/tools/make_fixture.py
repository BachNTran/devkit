#!/usr/bin/env python3
"""Generate viewer/fixtures/model.json — a realistic SPEC §5 model for building
and testing the viewer before the engine produces the real one.

Run:  python3 tools/make_fixture.py   (from viewer/)
Deterministic: same output every run.
"""
import hashlib
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "fixtures", "model.json")


def sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def canon(o) -> str:
    return json.dumps(o, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


MODULES = {}
ORDER = []


def module(id, title, kind, layer, parent, summary, repo, path, **kw):
    m = {
        "id": id, "title": title, "kind": kind, "layer": layer,
        "summary": summary, "repo": repo, "path": path, "parent": parent,
        "children": [], "provides": [], "requires": [], "implements": [],
        "artifacts": [], "requirements": [], "tests": [], "verify": [],
        "status": "none", "approved": False, "facets": [], "defaultFacet": "",
        # DIA-18: the dev kit's repos (foundation, engine, viewer) or the content they organize
        "origin": "workspace" if parent is None else "devkit" if repo in ("foundation", "engine", "viewer") else "content",
    }
    m.update(kw)
    MODULES[id] = m
    ORDER.append(id)
    if parent:
        MODULES[parent]["children"].append(id)
    return m


def files(m, spec):
    """spec: list of (role, path)"""
    arts = [{"role": "manifest", "path": "module.yaml", "sha256": sha(m["id"] + "module.yaml")}]
    for role, p in spec:
        arts.append({"role": role, "path": p, "sha256": sha(m["id"] + p)})
    m["artifacts"] = arts
    lines = "".join(f"{a['path']}\t{a['sha256']}\n" for a in sorted(arts, key=lambda a: a["path"]))
    m["hash"] = "sha256:" + sha(lines)
    m["closure"] = "sha256:" + sha(m["hash"] + "closure")


def doc(mid, facet, anchor, md):
    """Resolved block text (SPEC §3, DOC-7): a section of <module>/facets/<facet>.md."""
    base = MODULES[mid]["path"]
    return {"path": (base + "/" if base else "") + f"facets/{facet}.md", "anchor": anchor, "markdown": md.strip() + "\n"}


# ---------------------------------------------------------------- nodes/edges
class F:
    def __init__(self, mid, id, viewpoint, title, summary=None, derived=False, direction="RIGHT"):
        self.mid, self.id = mid, id
        self.f = {"id": id, "viewpoint": viewpoint, "title": title, "derived": derived,
                  "direction": direction, "nodes": [], "edges": []}
        if summary:
            self.f["summary"] = summary
        self.reviews = {}

    def n(self, id, kind, label, review=None, **kw):
        node = {"id": id, "kind": kind, "label": label}
        node.update({k: v for k, v in kw.items() if v is not None})
        self.f["nodes"].append(node)
        if review:
            self.reviews[id] = review
        return id

    def e(self, a, b, kind="flow", label=None):
        ed = {"id": f"{a}->{b}:{kind}", "from": a, "to": b, "kind": kind}
        if label:
            ed["label"] = label
        # de-dupe ids
        ids = {x["id"] for x in self.f["edges"]}
        i = 2
        base = ed["id"]
        while ed["id"] in ids:
            ed["id"] = f"{base}#{i}"
            i += 1
        self.f["edges"].append(ed)

    def done(self):
        derived = self.f["derived"]
        for node in self.f["nodes"]:
            out = sorted([[e["to"], e["kind"], e.get("label", "")] for e in self.f["edges"] if e["from"] == node["id"]])
            body = {k: node.get(k) for k in ("kind", "label", "detail", "module", "facet", "source", "group", "style")}
            node["hash"] = sha(canon([body, out]))[:16]
            if derived:
                node["review"] = "n/a"
            else:
                node["review"] = self.reviews.get(node["id"], "approved")
        MODULES[self.mid]["facets"].append(self.f)
        return self.f


# ================================================================ modules
W = module("workspace", "Dev Kit — sample workspace", "workspace", "workspace", None,
           "The platform (rules, engine, viewer) and one firmware sample that exercises it.",
           None, "",
           description="The **workspace** is the root module, synthesised by the engine from "
                       "`devkit.workspace.yaml`.\n\nEvery repo below is itself a module; open one to go a level deeper.")

module("foundation", "Foundation", "repo", "foundation", "workspace",
       "The philosophy, expressed as modules with authored workflow facets.", "foundation", "foundation",
       description="Principles that every other module follows: *everything is a module*, content-addressed trust, planned releases.")
module("foundation.module", "Module development philosophy", "standard", "foundation", "foundation",
       "What a module is, what it must contain, and how it earns 'verified'.", "foundation", "foundation/module",
       default_facet="workflow")
module("foundation.traveler", "Traveler & content-addressed trust", "standard", "foundation", "foundation",
       "Verification records bound to closure hashes; unchanged hash means no re-test.", "foundation", "foundation/traveler")
module("foundation.release", "Planned releases", "standard", "foundation", "foundation",
       "Work items belong to a release whose scope is locked before work starts.", "foundation", "foundation/release")

module("engine", "Engine", "repo", "platform", "workspace",
       "Turns module files into the navigable model: core, CLI, HTTP API, MCP server.", "engine", "engine", language="typescript")
module("engine.core", "Engine core", "service", "platform", "engine",
       "Scans modules, hashes artifacts, derives facets, validates, emits model.json.", "engine", "engine/core", language="typescript")
module("engine.cli", "facet CLI", "tool", "platform", "engine",
       "facet scan | verify | approve | lock — the command-line front of the engine.", "engine", "engine/cli", language="typescript")
module("engine.api", "HTTP API", "service", "platform", "engine",
       "Serves /api/model, /api/events (SSE), /api/approve and work-item threads.", "engine", "engine/api", language="typescript")
module("engine.mcp", "MCP server", "service", "platform", "engine",
       "Exposes the model and actions to LLM agents over the Model Context Protocol.", "engine", "engine/mcp", language="typescript")

module("viewer", "Viewer", "repo", "platform", "workspace",
       "This canvas: drill-down, multi-facet diagram explorer that reads model.json.", "viewer", "viewer", language="typescript")

module("fw-platform", "Firmware platform", "repo", "platform", "workspace",
       "Common firmware for every product: HAL interfaces, drivers, scheduler and a host port.", "fw-platform",
       "core", language="c",
       description="Same MCU, different carrier boards. The platform has **pieces but no mission**: drivers, "
                   "HAL interfaces and a scheduler. Products compose them.")
module("fw.hal", "Hardware abstraction layer", "subsystem", "platform", "fw-platform",
       "Interfaces the drivers depend on; ports implement them per target.", "fw-platform", "core/hal", language="c")
module("fw.hal.i2c", "I2C bus interface", "interface", "platform", "fw.hal",
       "Blocking I2C master transfer contract used by sensor drivers.", "fw-platform", "core/hal/i2c", language="c")
module("fw.hal.gpio", "GPIO interface", "interface", "platform", "fw.hal",
       "Digital pins: configure, write, read, edge interrupt registration.", "fw-platform", "core/hal/gpio", language="c")
module("fw.hal.timer", "Timer interface", "interface", "platform", "fw.hal",
       "Monotonic millisecond tick and one-shot delays.", "fw-platform", "core/hal/timer", language="c")
module("fw.drivers", "Drivers", "subsystem", "platform", "fw-platform",
       "Device drivers written only against HAL interfaces.", "fw-platform", "core/drivers", language="c")
module("fw.drv.sht3x", "SHT3x temperature & humidity driver", "driver", "platform", "fw.drivers",
       "Single-shot measurements with CRC-8 check over an injected I2C bus.", "fw-platform",
       "core/drivers/sht3x", language="c", default_facet="runtime",
       description="Driver for the Sensirion **SHT30/31/35**.\n\n- single-shot, high repeatability\n- CRC-8 (poly 0x31) on every word\n- no heap, no globals\n\n```c\nsht3x_t s;\nsht3x_init(&s, bus, 0x44);\nsht3x_measure(&s, &out);\n```")
module("fw.drv.rgbled", "RGB status LED driver", "driver", "platform", "fw.drivers",
       "Drives a common-anode RGB LED through three GPIO pins with blink patterns.", "fw-platform",
       "core/drivers/rgbled", language="c")
module("fw.iface.env_sensor", "Environmental sensor interface", "interface", "platform", "fw-platform",
       "Generic temperature/humidity reading contract that products depend on.", "fw-platform",
       "core/iface/env_sensor", language="c")
module("fw.sched", "Cooperative scheduler", "service", "platform", "fw-platform",
       "Periodic tasks on a millisecond tick; ISR-safe event queue.", "fw-platform", "core/sched", language="c")
module("fw.port.host", "Host port", "port", "platform", "fw-platform",
       "Implements the HAL on a PC so every module can be tested without hardware.", "fw-platform",
       "core/port/host", language="c")

module("thermo-alarm", "Thermo alarm product", "repo", "product", "workspace",
       "Over-temperature alarm: SHT3x sensor, RGB indicator, one button to acknowledge.", "thermo-alarm",
       "projects/thermo-alarm", language="c", default_facet="runtime",
       description="The **product** is the composition root: it instantiates the platform pieces, injects interfaces, "
                   "and gives them a mission.\n\n| Behaviour | Value |\n|---|---|\n| Sample period | 1 s |\n| Alarm threshold | 30.0 °C |\n| Hysteresis | 1.0 °C |")
module("thermo.app", "Alarm application", "app", "product", "thermo-alarm",
       "The mission: sample, decide, indicate, acknowledge.", "thermo-alarm", "projects/thermo-alarm/app", language="c")
module("thermo.app.alarm", "Alarm state machine", "service", "product", "thermo.app",
       "Idle / alarm / acknowledged with hysteresis; pure logic, no I/O.", "thermo-alarm",
       "projects/thermo-alarm/app/alarm", language="c")
module("thermo.board", "Carrier board B composition", "port", "product", "thermo-alarm",
       "Pin map and HAL instances for carrier board B; wires drivers into the app.", "thermo-alarm",
       "projects/thermo-alarm/board", language="c")
module("thermo.docs", "Product documentation", "docs", "product", "thermo-alarm",
       "User manual and certification notes (no facets yet).", "thermo-alarm", "projects/thermo-alarm/docs")

# ------------------------------------------------------------ interfaces
REPO_VERSION = {"foundation": "0.4.0", "engine": "0.4.0", "viewer": "0.4.0", "fw-platform": "1.2.0", "thermo-alarm": "0.3.1"}
# repo versions live in workspace.repos (SPEC §5 RepoView), not on the module view


def prov(mid, id, title, header=None, summary=None, ops=None):
    p = {"id": id, "title": title}
    if header: p["header"] = header
    if summary: p["summary"] = summary
    if ops: p["operations"] = [dict(zip(("name", "signature", "summary"), o)) for o in ops]
    MODULES[mid]["provides"].append(p)


def req(mid, iface, as_, summary, resolved=True):
    MODULES[mid]["requires"].append({"interface": iface, "as": as_, "summary": summary, "resolved": resolved})


prov("fw.hal.i2c", "i2c_bus", "I2C bus", "include/hal_i2c.h", "Blocking master transfers.", [
    ("i2c_write", "int i2c_write(const i2c_bus_t*, uint8_t addr, const uint8_t* buf, size_t n)", "Write n bytes."),
    ("i2c_read", "int i2c_read(const i2c_bus_t*, uint8_t addr, uint8_t* buf, size_t n)", "Read n bytes."),
])
prov("fw.hal.gpio", "gpio_pin", "GPIO pin", "include/hal_gpio.h", "Configure, write, read, edge IRQ.", [
    ("gpio_write", "void gpio_write(const gpio_pin_t*, bool level)", None),
    ("gpio_read", "bool gpio_read(const gpio_pin_t*)", None),
    ("gpio_on_edge", "void gpio_on_edge(const gpio_pin_t*, gpio_edge_t, gpio_cb_t cb, void* ctx)", "Callback runs in ISR context."),
])
prov("fw.hal.timer", "tick", "Millisecond tick", "include/hal_timer.h", None, [
    ("timer_now_ms", "uint32_t timer_now_ms(void)", None),
    ("timer_delay_ms", "void timer_delay_ms(uint32_t ms)", "Busy-wait; only for init sequences."),
])
prov("fw.drv.sht3x", "sht3x_api", "SHT3x driver API", "include/sht3x.h", "Init, measure, soft reset.", [
    ("sht3x_init", "sht3x_status_t sht3x_init(sht3x_t*, const i2c_bus_t*, uint8_t addr)", "Soft reset then status read."),
    ("sht3x_measure", "sht3x_status_t sht3x_measure(sht3x_t*, sht3x_reading_t* out)", "Single-shot, high repeatability, CRC checked."),
])
prov("fw.iface.env_sensor", "env_sensor", "Environmental sensor", "include/env_sensor.h", "Vtable: read(°C×100, %RH×100).", [
    ("read", "int (*read)(void* self, int32_t* t_cdeg, int32_t* rh_cpct)", None),
])
prov("fw.drv.rgbled", "rgbled_api", "RGB LED API", "include/rgbled.h", None, [
    ("rgbled_set", "void rgbled_set(rgbled_t*, rgb_t colour)", None),
    ("rgbled_blink", "void rgbled_blink(rgbled_t*, rgb_t colour, uint16_t period_ms)", None),
])
prov("fw.sched", "scheduler", "Scheduler", "include/sched.h", "Periodic tasks and ISR-safe events.", [
    ("sched_every", "void sched_every(sched_t*, uint32_t period_ms, task_fn fn, void* ctx)", None),
    ("sched_post", "bool sched_post(sched_t*, event_t ev)", "ISR-safe."),
    ("sched_run", "noreturn void sched_run(sched_t*)", None),
])
prov("thermo.app.alarm", "alarm_sm", "Alarm state machine", "alarm.h", None, [
    ("alarm_step", "alarm_out_t alarm_step(alarm_t*, int32_t t_cdeg, bool ack)", None)])
prov("engine.core", "model_api", "Model API", None, "Produces model.json; served at GET /api/model.")
prov("engine.api", "http_api", "HTTP API", None, "/api/model, /api/events, /api/approve, /api/work/:id/thread")

req("fw.drv.sht3x", "fw.hal.i2c#i2c_bus", "bus", "I2C master used to talk to the sensor")
req("fw.drv.sht3x", "fw.hal.timer#tick", "tick", "Measurement wait (15 ms)")
MODULES["fw.drv.sht3x"]["implements"] = ["fw.iface.env_sensor#env_sensor"]
req("fw.drv.rgbled", "fw.hal.gpio#gpio_pin", "pins", "Three pins: R, G, B")
req("fw.sched", "fw.hal.timer#tick", "tick", "Time base")
MODULES["fw.port.host"]["implements"] = ["fw.hal.i2c#i2c_bus", "fw.hal.gpio#gpio_pin", "fw.hal.timer#tick"]
req("thermo.app", "fw.iface.env_sensor#env_sensor", "sensor", "Any temperature source")
req("thermo.app", "fw.drv.rgbled#rgbled_api", "led", "Status indicator")
req("thermo.app", "fw.sched#scheduler", "sched", "Periodic sampling and button events")
req("thermo.app", "fw.hal.gpio#gpio_pin", "button", "Acknowledge button (falling edge)")
req("thermo.app", "thermo.app.alarm#alarm_sm", "sm", "Decision logic")
req("thermo.board", "fw.hal.i2c#i2c_bus", "i2c1", "Board I2C1 instance")
req("thermo.board", "fw.port.stm32#hal", "hal", "Target port (not in this workspace yet)", resolved=False)
req("engine.api", "engine.core#model_api", "model", "Model to serve")
req("engine.mcp", "engine.core#model_api", "model", "Model to expose")
req("engine.cli", "engine.core#model_api", "model", "Scan/verify")
req("viewer", "engine.core#model_api", "model", "reads model.json / GET /api/model")

# ------------------------------------------------------------ artifacts
c_mod = lambda name: [("source", f"src/{name}.c"), ("include", f"include/{name}.h"), ("requirements", "requirements.yaml"),
                      ("testplan", "testplan.yaml"), ("tests", f"test/host/test_{name}.c"), ("build", "CMakeLists.txt"),
                      ("docs", "README.md")]
files(W, [("facets", "facets/overview.facet.yaml"), ("docs", "README.md")])
for mid in ORDER:
    m = MODULES[mid]
    if mid == "workspace":
        continue
    if mid == "fw.drv.sht3x":
        files(m, [("source", "src/sht3x.c"), ("source", "src/sht3x_crc.c"), ("include", "include/sht3x.h"),
                  ("requirements", "requirements.yaml"), ("testplan", "testplan.yaml"),
                  ("tests", "test/host/test_sht3x.c"), ("tests", "test/host/CMakeLists.txt"),
                  ("tests", "test/hw/README.md"), ("tests", "test/hw/devkit_a_sanity.c"),
                  ("fakes", "fakes/fake_i2c.c"), ("fakes", "fakes/fake_i2c.h"), ("fakes", "fakes/fake_tick.c"),
                  ("build", "CMakeLists.txt"), ("docs", "README.md"), ("docs", "docs/datasheet-notes.md"),
                  ("facets", "facets/runtime.facet.yaml"), ("facets", "facets/runtime.layout.json"),
                  ("docs", "docs/very/deeply/nested/directory/structure/for/testing/middle-ellipsis/calibration-notes-2026.md")])
        m["artifacts"].append({"role": "lock", "path": "module.lock.json", "sha256": sha("lock")})
        m["artifacts"].append({"role": "traveler", "path": "traveler.json", "sha256": sha("trav")})
    elif m["language"] == "c" if "language" in m else False:
        files(m, c_mod(mid.split(".")[-1].replace("-", "_")))
    elif mid.startswith("engine") or mid == "viewer":
        files(m, [("source", "src/index.ts"), ("build", "package.json"), ("docs", "README.md")])
    else:
        files(m, [("docs", "README.md")])

# ------------------------------------------------------------ requirements & tests
def R(mid, id, title, text=None, parent=None):
    r = {"id": id, "title": title}
    if text: r["text"] = text
    if parent: r["parent"] = parent
    MODULES[mid]["requirements"].append(r)


def T(mid, id, title, env, kind, verifies, result, file=None, function=None, setup=None, checks=None):
    t = {"id": id, "title": title, "env": env, "kind": kind, "verifies": verifies, "result": result}
    if file: t["file"] = file
    if function: t["function"] = function
    if setup: t["setup"] = setup
    if checks: t["checks"] = checks
    MODULES[mid]["tests"].append(t)


R("fw.drv.sht3x", "SHT3X-REQ-001", "Soft reset on init", "The driver shall issue a soft reset command (0x30A2) during init.", "THERMO-REQ-002")
R("fw.drv.sht3x", "SHT3X-REQ-002", "Single-shot measurement", "The driver shall use single-shot, high-repeatability mode without clock stretching.", "THERMO-REQ-001")
R("fw.drv.sht3x", "SHT3X-REQ-003", "CRC check", "The driver shall reject any word whose CRC-8 does not match.", "THERMO-REQ-003")
R("fw.drv.sht3x", "SHT3X-REQ-004", "Conversion accuracy", "Converted values shall match the datasheet formula to within 0.01 °C / 0.01 %RH.")
R("fw.drv.sht3x", "SHT3X-REQ-005", "Bus error propagation", "Any I2C error shall be returned as SHT3X_ERR_BUS without retry.")
T("fw.drv.sht3x", "SHT3X-TC-001", "Init sends soft reset", "host", "unit", ["SHT3X-REQ-001"], "pass",
  "test/host/test_sht3x.c", "test_init_sends_soft_reset", "Fake I2C records writes", ["write of 0x30A2 observed"])
T("fw.drv.sht3x", "SHT3X-TC-002", "Measure uses 0x2400", "host", "unit", ["SHT3X-REQ-002"], "pass",
  "test/host/test_sht3x.c", "test_measure_cmd", "Fake I2C", ["write of 0x2400", "15 ms wait requested from tick"])
T("fw.drv.sht3x", "SHT3X-TC-003", "Bad CRC rejected", "host", "unit", ["SHT3X-REQ-003"], "fail",
  "test/host/test_sht3x.c", "test_bad_crc", "Fake I2C returns a frame with a corrupted temperature CRC", ["returns SHT3X_ERR_CRC", "output untouched"])
T("fw.drv.sht3x", "SHT3X-TC-004", "Conversion table", "host", "unit", ["SHT3X-REQ-004"], "pass",
  "test/host/test_sht3x.c", "test_conversion_table", None, ["12 datasheet points within tolerance"])
T("fw.drv.sht3x", "SHT3X-TC-005", "Bus NACK propagates", "host", "unit", ["SHT3X-REQ-005"], "stale",
  "test/host/test_sht3x.c", "test_bus_nack")
T("fw.drv.sht3x", "SHT3X-TC-010", "On-target reading plausible", "hw:devkit-a", "hw", ["SHT3X-REQ-002", "SHT3X-REQ-004"], "not-run",
  "test/hw/devkit_a_sanity.c", "hw_sanity", "DevKit A + SHT31 breakout on I2C1, room 20-25 °C, J-Link attached",
  ["reading 18-30 °C", "RH 20-70 %", "two reads differ by < 0.5 °C"])
MODULES["fw.drv.sht3x"]["verify"] = [
    {"env": "host", "title": "Host unit tests against fake I2C", "run": "cmake -S test/host -B build/host -G Ninja && cmake --build build/host && ctest --test-dir build/host",
     "status": "failed", "record": {"result": "fail", "at": "2026-12-17T21:04:00Z", "by": "engine", "summary": "4/5 cases (SHT3X-TC-003 failed)"}},
    {"env": "hw:devkit-a", "title": "On-target sanity on DevKit A", "manual": True, "procedure": "test/hw/README.md", "status": "unverified"},
]

# product requirements, many (40+ node facet)
for i, (title, text) in enumerate([
    ("Sample temperature every second", "The product shall sample ambient temperature at 1 Hz ± 5 %."),
    ("Sensor ready within 100 ms of boot", "The sensor shall be initialised within 100 ms of power-on."),
    ("Reject corrupted readings", "A corrupted reading shall be discarded and never trigger an alarm."),
    ("Alarm above threshold", "The product shall raise an alarm when temperature exceeds 30.0 °C."),
    ("Hysteresis", "The alarm shall clear only when temperature drops below 29.0 °C."),
    ("Red blink while alarming", "While alarming, the LED shall blink red at 2 Hz."),
    ("Green when normal", "While normal, the LED shall be steady green at 10 % brightness."),
    ("Acknowledge button", "Pressing the button shall acknowledge an active alarm within 50 ms."),
    ("Acknowledged indication", "An acknowledged alarm shall show steady amber until it clears."),
    ("Sensor fault indication", "Three consecutive failed reads shall show a blue blink (sensor fault)."),
    ("Recover from sensor fault", "A good read after a fault shall restore normal operation."),
    ("No dynamic memory", "Firmware shall not use heap allocation."),
    ("Watchdog", "The main loop shall feed the independent watchdog at least every 500 ms."),
    ("Power budget under 5 mA average while normal, measured over one minute at 3.3 V supply", None),
    ("Configurable threshold at build time", "Threshold and hysteresis shall be compile-time constants."),
    ("Board bring-up self test", "On boot the LED shall cycle R, G, B once (200 ms each)."),
], start=1):
    R("thermo-alarm", f"THERMO-REQ-{i:03d}", title, text)
res = ["pass", "pass", "fail", "pass", "stale", "pass", "not-run", "pass", "pass", "stale", "pass", "pass", "not-run", "fail", "pass", "pass",
       "pass", "stale", "pass", "not-run", "pass", "pass", "pass", "pass"]
for i in range(1, 25):
    env = "host" if i <= 16 else ("hw:board-b" if i <= 22 else "hil:bench")
    kind = "integration" if i <= 16 else "hw"
    verifies = [f"THERMO-REQ-{((i - 1) % 16) + 1:03d}"]
    if i % 5 == 0:
        verifies.append(f"THERMO-REQ-{((i + 3) % 16) + 1:03d}")
    T("thermo-alarm", f"THERMO-TC-{i:03d}", [
        "1 Hz sampling cadence", "Boot to first read", "Corrupt read ignored", "Alarm trips at 30.1 °C",
        "Clears at 28.9 °C", "Red blink timing", "Green steady", "Button ack latency", "Amber after ack",
        "Fault after 3 failures", "Fault recovery", "Linker map has no malloc", "Watchdog fed", "Current draw",
        "Threshold constant", "Self-test colours", "Board: sensor responds", "Board: LED colours", "Board: button edge",
        "Board: watchdog reset", "Board: 24 h soak", "Board: cold start", "Bench: chamber sweep 20→40 °C", "Bench: brown-out"][i - 1],
      env, kind, verifies, res[i - 1], f"test/{env.split(':')[0]}/test_app.c", f"tc_{i:03d}",
      "Host port + fake env_sensor scripted with a temperature ramp" if env == "host" else "Carrier board B, USB power, logic analyser on LED pins",
      ["cadence 1000 ± 50 ms"] if i == 1 else None)
MODULES["thermo-alarm"]["verify"] = [
    {"env": "host", "title": "Integration tests on host port", "status": "stale",
     "record": {"result": "pass", "at": "2026-12-12T09:30:00Z", "by": "engine", "summary": "16/16 cases"}},
    {"env": "hw:board-b", "title": "Carrier board B checks", "manual": True, "status": "verified",
     "record": {"result": "pass", "at": "2026-12-15T16:20:00Z", "by": "human:dev", "summary": "6/6 cases, signed off"}},
    {"env": "hil:bench", "title": "Climate-chamber bench", "status": "unverified"},
]
R("thermo.app.alarm", "ALARM-REQ-001", "Trip above threshold", parent="THERMO-REQ-004")
R("thermo.app.alarm", "ALARM-REQ-002", "Hysteresis band", parent="THERMO-REQ-005")
T("thermo.app.alarm", "ALARM-TC-001", "Trip", "host", "unit", ["ALARM-REQ-001"], "pass")
T("thermo.app.alarm", "ALARM-TC-002", "Hysteresis", "host", "unit", ["ALARM-REQ-002"], "pass")
MODULES["thermo.app.alarm"]["verify"] = [{"env": "host", "status": "verified", "record": {"result": "pass", "at": "2026-12-16T10:00:00Z", "by": "engine", "summary": "2/2"}}]

def setv(mid, status, envs):
    MODULES[mid]["status"] = status
    if envs:
        MODULES[mid]["verify"] = envs


setv("fw.drv.sht3x", "failed", None)
setv("thermo-alarm", "stale", None)
setv("thermo.app.alarm", "verified", None)
setv("fw.drv.rgbled", "partial", [
    {"env": "host", "status": "verified", "record": {"result": "pass", "at": "2026-12-14T08:00:00Z", "by": "engine", "summary": "7/7"}},
    {"env": "hw:devkit-a", "manual": True, "status": "unverified", "title": "Eyeball colours on DevKit A"}])
setv("fw.hal.i2c", "verified", [{"env": "host", "status": "verified", "record": {"result": "pass", "at": "2026-12-11T08:00:00Z", "by": "engine", "summary": "3/3"}}])
setv("fw.hal.gpio", "verified", [{"env": "host", "status": "verified", "record": {"result": "pass", "at": "2026-12-11T08:00:00Z", "by": "engine", "summary": "4/4"}}])
setv("fw.hal.timer", "stale", [{"env": "host", "status": "stale", "record": {"result": "pass", "at": "2026-12-01T08:00:00Z", "by": "engine", "summary": "2/2"}}])
setv("fw.sched", "unverified", [{"env": "host", "status": "unverified", "title": "Scheduler unit tests"}])
setv("fw.port.host", "verified", [{"env": "host", "status": "verified", "record": {"result": "pass", "at": "2026-12-16T08:00:00Z", "by": "engine", "summary": "5/5"}}])
setv("thermo.app", "partial", [
    {"env": "host", "status": "verified", "record": {"result": "pass", "at": "2026-12-16T11:00:00Z", "by": "engine", "summary": "9/9"}},
    {"env": "hw:board-b", "manual": True, "status": "unverified"}])
setv("engine.core", "verified", [{"env": "node", "status": "verified", "record": {"result": "pass", "at": "2026-12-18T07:00:00Z", "by": "engine", "summary": "41/41"}}])
setv("engine.api", "unverified", [{"env": "node", "status": "unverified"}])
setv("viewer", "unverified", [{"env": "browser", "status": "unverified", "title": "Playwright screenshots + assertions"}])
MODULES["fw.drv.sht3x"]["approved"] = False
MODULES["fw.hal.i2c"]["approved"] = True
MODULES["thermo.app.alarm"]["approved"] = True

# ================================================================ work
ITEMS = [
    {"id": "WI-0001", "title": "Add CRC check to SHT3x reads", "type": "feature", "status": "in_progress", "release": "R-0.2.0",
     "touches": ["fw.drv.sht3x"], "owner": "agent:fw-worker",
     "summary": "Validate the CRC-8 of both words of every measurement frame; return SHT3X_ERR_CRC on mismatch.",
     "thread": [
         {"at": "2026-12-10T10:00:00Z", "from": "orchestrator", "kind": "note", "text": "Scope: driver only. Product handling of the new error is WI-0003."},
         {"at": "2026-12-10T10:40:00Z", "from": "agent:fw-worker", "kind": "note", "text": "Added `sht3x_crc8()` and SHT3X-TC-003. Test currently **fails** — the fake returns the CRC byte in the wrong position."},
         {"at": "2026-12-11T09:12:00Z", "from": "agent:fw-worker", "kind": "question", "open": True,
          "text": "Should a CRC failure on the humidity word discard the temperature too, or return a partial reading? The datasheet is silent; THERMO-REQ-003 says 'corrupted reading' without defining it."},
         {"at": "2026-12-11T09:30:00Z", "from": "orchestrator", "kind": "note", "text": "Escalated to human — this changes the ICD."},
         {"at": "2026-12-12T16:00:00Z", "from": "agent:fw-worker", "kind": "report", "text": "CRC check in for both words; the fake now puts the CRC byte after each word. TC-003 passes on host.",
          "files": ["core/drivers/sht3x/src/sht3x_crc.c", "core/drivers/sht3x/test/fake_i2c.c", "core/drivers/sht3x/testplan.yaml"]},
     ]},
    {"id": "WI-0002", "title": "RGB LED blink patterns", "type": "feature", "status": "done", "release": "R-0.2.0",
     "touches": ["fw.drv.rgbled"], "owner": "agent:fw-worker", "summary": "rgbled_blink with period; used by alarm and fault indication.",
     "thread": [{"at": "2026-12-08T12:00:00Z", "from": "agent:fw-worker", "kind": "note", "text": "Done, 7/7 host tests."},
                {"at": "2026-12-08T15:00:00Z", "from": "human", "kind": "answer", "text": "Approved."}]},
    {"id": "WI-0003", "title": "Show sensor-fault indication after three failed reads", "type": "feature", "status": "review", "release": "R-0.2.0",
     "touches": ["thermo.app", "thermo.app.alarm"], "owner": "agent:product-worker", "summary": "Blue blink after 3 consecutive failures; recover on first good read.",
     "thread": [{"at": "2026-12-12T08:00:00Z", "from": "agent:product-worker", "kind": "note", "text": "Runtime facet updated — two blocks changed, please approve."}]},
    {"id": "WI-0004", "title": "Timer tick wraps at 49.7 days", "type": "bug", "status": "blocked", "release": "R-0.2.0",
     "touches": ["fw.hal.timer", "fw.sched"], "owner": "agent:fw-worker", "summary": "Scheduler compares absolute ticks; must use wrap-safe subtraction.",
     "thread": [{"at": "2026-12-13T08:00:00Z", "from": "agent:fw-worker", "kind": "question", "open": True, "text": "Blocked: may I change the `tick` interface to 64-bit? It touches every port."}]},
    {"id": "WI-0005", "title": "Engine: derive interfaces facet", "type": "feature", "status": "done", "release": "R-0.1.0",
     "touches": ["engine.core"], "owner": "agent:engine-worker", "summary": "", "thread": []},
    {"id": "WI-0006", "title": "Viewer: approve changed blocks", "type": "feature", "status": "in_progress", "release": "R-0.2.0",
     "touches": ["viewer", "engine.api"], "owner": "agent:viewer-worker", "summary": "Review badges, step-through chip, POST /api/approve.", "thread": []},
    {"id": "WI-0007", "title": "Board B bring-up checklist", "type": "chore", "status": "planned", "release": "R-0.3.0",
     "touches": ["thermo.board"], "owner": "human:dev", "summary": "Write the manual procedure for hw:board-b.", "thread": []},
    {"id": "WI-0008", "title": "STM32 port", "type": "feature", "status": "planned", "release": "R-0.3.0",
     "touches": ["thermo.board"], "owner": "agent:fw-worker", "summary": "Implements HAL on the real MCU.", "thread": []},
    {"id": "WI-0009", "title": "MCP: work-item thread tools", "type": "feature", "status": "planned", "release": "R-0.3.0",
     "touches": ["engine.mcp"], "owner": "agent:engine-worker", "summary": "", "thread": []},
    # point and tell (SPEC §4.4): made by right-clicking a block; in no release yet
    {"id": "WI-0010", "title": "Split the CRC check into a helper per word", "type": "feature", "status": "planned",
     "touches": ["fw.drv.sht3x"], "place": {"module": "fw.drv.sht3x", "facet": "runtime", "block": "crc"},
     "summary": "Split the CRC check into a helper per word",
     "thread": [{"at": "2026-12-18T18:00:00Z", "from": "human", "kind": "ask", "text": "Split the CRC check into a helper per word",
                 "place": {"module": "fw.drv.sht3x", "facet": "runtime", "block": "crc"}}]},
]
# WRK-10: topics
for _it in ITEMS:
    _t = {"WI-0001": "sensor-reads", "WI-0003": "sensor-reads", "WI-0010": "sensor-reads", "WI-0004": "scheduler",
          "WI-0005": "hub", "WI-0006": "hub", "WI-0009": "hub", "WI-0007": "board-b", "WI-0008": "board-b"}.get(_it["id"])
    if _t:
        _it["topic"] = _t
RELEASES = [
    {"id": "R-0.1.0", "title": "Skeleton", "status": "released", "locked_at": "2026-11-20T09:00:00Z", "items": ["WI-0005"],
     "scope_hash": "sha256:" + sha("WI-0005"), "goal": "Engine emits a model; viewer draws it."},
    {"id": "R-0.2.0", "title": "Trustworthy readings", "status": "in_progress", "locked_at": "2026-12-05T09:00:00Z",
     "items": ["WI-0001", "WI-0002", "WI-0003", "WI-0004", "WI-0006"],
     "scope_hash": "sha256:" + sha("\n".join(sorted(["WI-0001", "WI-0002", "WI-0003", "WI-0004", "WI-0006"]))),
     "goal": "Corrupt readings never raise an alarm, and humans can approve changed design blocks."},
    {"id": "R-0.3.0", "title": "Real hardware", "status": "planning", "items": ["WI-0007", "WI-0008", "WI-0009"],
     "goal": "Run on carrier board B with the STM32 port."},
]

# ================================================================ facets
def derived_overview(mid):
    m = MODULES[mid]
    f = F(mid, "overview", "overview", "Overview", derived=True)
    if m["children"]:
        for c in m["children"]:
            cm = MODULES[c]
            f.n("mod:" + c, "module", cm["title"], module=c, status=cm["status"], detail=cm["summary"])
        provider = {}
        for c in m["children"]:
            for p in MODULES[c]["provides"]:
                provider[f"{c}#{p['id']}"] = c
            for im in MODULES[c]["implements"]:
                pass
        for c in m["children"]:
            for r in MODULES[c]["requires"]:
                pm = r["interface"].split("#")[0]
                # map to a child that is or contains pm
                tgt = None
                for c2 in m["children"]:
                    if pm == c2 or pm.startswith(c2 + "."):
                        tgt = c2
                if tgt and tgt != c:
                    f.e("mod:" + c, "mod:" + tgt, "uses", r.get("as"))
    else:
        f.n("self", "module", m["title"], module=None, status=m["status"], detail=m["summary"])
    for p in m["provides"]:
        nid = f.n("if:" + p["id"], "interface", p["id"], detail=p.get("summary"))
        src = "self" if not m["children"] else None
        if src:
            f.e(src, nid, "provides")
    for r in m["requires"]:
        pm = r["interface"].split("#")[0]
        nid = f.n("req:" + r["interface"], "interface", r["interface"].split("#")[1],
                  module=pm if pm in MODULES else None, detail=r.get("summary"),
                  tags=None if r["resolved"] else ["unresolved"])
        if not m["children"]:
            f.e("self", nid, "uses", r.get("as"))
    for im in m["implements"]:
        pm = im.split("#")[0]
        nid = f.n("impl:" + im, "interface", im.split("#")[1], module=pm, detail="implemented here")
        if not m["children"]:
            f.e("self", nid, "provides", "implements")
    return f.done()


def derived_interfaces(mid):
    m = MODULES[mid]
    if not (m["provides"] or m["requires"]):
        return
    f = F(mid, "interfaces", "interfaces", "Interfaces", derived=True)
    f.n("self", "module", m["title"], status=m["status"])
    for p in m["provides"]:
        ops = "\n".join(f"- `{o.get('signature', o['name'])}`" for o in p.get("operations", []))
        f.n("p:" + p["id"], "interface", p.get("title", p["id"]), detail=ops or p.get("summary"))
        f.e("self", "p:" + p["id"], "provides")
    for r in m["requires"]:
        pm = r["interface"].split("#")[0]
        f.n("r:" + r["interface"], "interface", r["interface"], module=pm if pm in MODULES else None, detail=r.get("summary"))
        f.e("self", "r:" + r["interface"], "uses", r.get("as"))
    f.done()


def derived_requirements(mid):
    m = MODULES[mid]
    if not m["requirements"]:
        return
    f = F(mid, "requirements", "requirements", "Requirements", derived=True, direction="RIGHT")
    for r in m["requirements"]:
        f.n("req:" + r["id"], "requirement", f"{r['id']} {r['title']}", detail=r.get("text"),
            data={"id": r["id"], "title": r["title"], "text": r.get("text"), "parent": r.get("parent")})
    for r in m["requirements"]:
        if r.get("parent"):
            pid = "req:" + r["parent"]
            if pid not in {n["id"] for n in f.f["nodes"]}:
                owner = next((k for k, mm in MODULES.items() if any(x["id"] == r["parent"] for x in mm["requirements"])), None)
                f.n(pid, "requirement", r["parent"], module=owner, data={"id": r["parent"]})
            f.e("req:" + r["id"], pid, "traces")
    for t in m["tests"]:
        f.n("tc:" + t["id"], "test", f"{t['id']} {t['title']}", status=t["result"], data=dict(t))
        for v in t.get("verifies", []):
            f.e("tc:" + t["id"], "req:" + v, "verifies")
    f.done()


def derived_tests(mid):
    m = MODULES[mid]
    if not m["tests"]:
        return
    f = F(mid, "tests", "tests", "Tests", derived=True, direction="RIGHT")
    for v in m["verify"]:
        f.n("env:" + v["env"], "group", v.get("title") or v["env"], status=v["status"])
    for t in m["tests"]:
        f.n("tc:" + t["id"], "test", f"{t['id']} {t['title']}", group="env:" + t["env"] if any(v["env"] == t["env"] for v in m["verify"]) else None,
            status=t["result"], data=dict(t))
    for r in m["requirements"]:
        if any(r["id"] in t.get("verifies", []) for t in m["tests"]):
            f.n("req:" + r["id"], "requirement", f"{r['id']} {r['title']}", data={"id": r["id"], "title": r["title"], "text": r.get("text")})
    for t in m["tests"]:
        for v in t.get("verifies", []):
            if "req:" + v in {n["id"] for n in f.f["nodes"]}:
                f.e("tc:" + t["id"], "req:" + v, "verifies")
    f.done()


def derived_anatomy(mid):
    m = MODULES[mid]
    f = F(mid, "anatomy", "anatomy", "Anatomy", derived=True, direction="DOWN")
    roles = []
    for a in m["artifacts"]:
        if a["role"] not in roles:
            roles.append(a["role"])
    for r in roles:
        f.n("role:" + r, "group", r)
    for a in m["artifacts"]:
        f.n("file:" + a["path"], "artifact", a["path"], group="role:" + a["role"], data={"role": a["role"], "path": a["path"], "sha256": a["sha256"]})
    f.done()


def derived_work():
    f = F("workspace", "work", "work", "Work", derived=True, direction="RIGHT", summary="Releases, their locked scope, and what each item touches.")
    for r in RELEASES:
        f.n("rel:" + r["id"], "release", f"{r['id']} {r['title']}", data=dict(r), status=r["status"])
    touched = []
    for t in sorted({it["topic"] for it in ITEMS if it.get("topic")}):
        f.n("topic:" + t, "group", t, data={"topic": t})
    for it in ITEMS:
        f.n("wi:" + it["id"], "workitem", it["title"], data=dict(it), status=it["status"], group=("topic:" + it["topic"]) if it.get("topic") else None)
        if it.get("release"):
            f.e("rel:" + it["release"], "wi:" + it["id"], "contains")
        for t in it["touches"]:
            if t not in touched:
                touched.append(t)
    for t in touched:
        f.n("mod:" + t, "module", MODULES[t]["title"], module=t, status=MODULES[t]["status"])
    for it in ITEMS:
        for t in it["touches"]:
            f.e("wi:" + it["id"], "mod:" + t, "traces")
    f.done()


# ---------------- authored facets
# workspace overview (authored)
f = F("workspace", "overview", "overview", "Workspace", "Five repos. Foundation sets the rules; the product composes the platform.", direction="RIGHT")
f.n("foundation", "module", "Foundation", module="foundation", status="none", doc=doc("workspace", "overview", "foundation", """
The rules every other repo follows, written as modules with **workflow** facets.
Start with *Module development philosophy*.
"""))
f.n("engine", "module", "Engine", module="engine", status="partial")
f.n("viewer", "module", "Viewer", module="viewer", status="unverified", review="new")
f.n("fw", "module", "Firmware platform", module="fw-platform", status="partial")
f.n("thermo", "module", "Thermo alarm product", module="thermo-alarm", status="stale", detail="Composition root for the alarm product.")
f.n("work", "module", "Work: releases & items", module="workspace", facet="workspace#work", status="none", detail="Planned releases and the per-item threads.")
f.n("dev", "actor", "Developer", doc=doc("workspace", "overview", "dev", """
Owns the design: sketches on the canvas, leaves feedback, approves changed blocks.
Only a human approves (WAY-5).
"""))
f.n("agent", "actor", "LLM agents", tags=["robot"], doc=doc("workspace", "overview", "agent", """
Work through the engine's MCP server: read feedback, formalize drafts, write code against the design.
"""))
f.e("foundation", "fw", "traces", "rules")
f.e("foundation", "engine", "traces", "rules")
f.e("thermo", "fw", "uses", "composes")
f.e("engine", "viewer", "provides", "model.json")
f.e("dev", "viewer", "uses", "explores")
f.e("agent", "engine", "uses", "MCP")
f.e("engine", "fw", "data", "scans")
f.e("engine", "thermo", "data", "scans")
f.done()

# foundation.module workflow (authored, philosophy)
f = F("foundation.module", "workflow", "workflow", "Module development philosophy",
      "How a module is born, what it must contain, and how it earns trust.", direction="DOWN")
f.n("start", "start", "New module needed")
f.n("dir", "step", "Create directory + module.yaml", detail="A module **is** a directory with a `module.yaml` manifest. Nesting = directory nesting.", source=["module/README.md"])
f.n("ifc", "step", "Declare provides / requires", detail="Dependencies are **interfaces**, injected by the composer. Never reach for a concrete peer.")
f.n("reqs", "requirement", "Write requirements.yaml", detail="Each requirement may trace to a parent in another module.")
f.n("plan", "step", "Write testplan.yaml (test cases)", review="changed",
    detail="Each test case names its env, file::function and what it verifies. **Changed:** setup/checks are now mandatory for `hw` tests.")
f.n("src", "step", "Implement source + fakes")
f.n("sw", "decision", "Software only?", detail="Pure logic modules have only host envs.")
f.n("host", "test", "Host tests (fakes)", status="pass")
f.n("hw", "test", "Hardware tests on dev unit", status="not-run", review="new", detail="Manual procedure; result recorded by a human.")
f.n("trav", "store", "Update traveler.json", detail="Record bound to the module **closure** hash.")
f.n("lock", "artifact", "module.lock.json", detail="Per-file sha256 + module hash + closure.")
f.n("same", "decision", "Hash unchanged since last pass?")
f.n("skip", "step", "Skip re-test (still verified)")
f.n("appr", "actor", "Human approves blocks")
f.n("end", "end", "Module verified")
f.n("note", "note", "No version numbers: a module is identified by its content hash.")
for a, b in [("start", "dir"), ("dir", "ifc"), ("ifc", "reqs"), ("reqs", "plan"), ("plan", "src"), ("src", "sw")]:
    f.e(a, b)
f.e("sw", "host", "flow", "yes")
f.e("sw", "hw", "flow", "no")
f.e("hw", "trav", "data", "signed record")
f.e("host", "trav", "data", "results")
f.e("trav", "lock", "data")
f.e("lock", "same")
f.e("same", "skip", "flow", "yes")
f.e("same", "appr", "flow", "no")
f.e("skip", "end")
f.e("appr", "end")
f.e("host", "reqs", "verifies")
f.done()
derived_anatomy("foundation.module")

# sht3x runtime (authored, with layout + reviews)
f = F("fw.drv.sht3x", "runtime", "runtime", "Runtime flow", "What the driver does when asked for a measurement.", direction="RIGHT")
f.n("start", "start", "sht3x_measure()")
f.n("trig", "step", "Send single-shot command", source=["src/sht3x.c"], doc=doc("fw.drv.sht3x", "runtime", "trig", """
Writes the single-shot command over the injected `bus`.

| repeatability | command | max duration |
|---|---|---|
| high | `0x2400` | 15 ms |
| medium | `0x240B` | 6 ms |
| low | `0x2416` | 4 ms |

No clock stretching: the driver waits instead (see [Wait](#wait)).
"""))
f.n("i2c", "interface", "i2c_bus", module="fw.hal.i2c", detail="Injected as `bus`.")
f.n("wait", "step", "Wait 15 ms", source=["src/sht3x.c"], doc=doc("fw.drv.sht3x", "runtime", "wait", """
Uses the injected `tick.delay_ms`. 15 ms covers **high repeatability** only; medium needs 6 ms.
"""))
f.n("read", "step", "Read 6 bytes (T, CRC, RH, CRC)", source=["src/sht3x.c"])
f.n("crc", "decision", "Both CRCs valid?", review="changed", source=["src/sht3x_crc.c"], doc=doc("fw.drv.sht3x", "runtime", "crc", """
**Changed in WI-0001.** Each 16-bit word is followed by its CRC-8.

#### Polynomial

- polynomial `0x31` (x⁸ + x⁵ + x⁴ + 1)
- init `0xFF`, no final XOR
- checked for T and RH separately

```c
uint8_t crc = sht3x_crc8(buf, 2);   /* must equal buf[2] */
```

Open question: discard both words when only RH is bad?
"""))
f.n("conv", "step", "Convert raw → centi-°C / centi-%RH", source=["src/sht3x.c"], doc=doc("fw.drv.sht3x", "runtime", "conv", """
Integer maths only (no FPU on the target):

1. `t_cdeg = -4500 + (17500 * raw_t) / 65535`
2. `rh_cpct = (10000 * raw_rh) / 65535`
"""))
f.n("ok", "end", "SHT3X_OK + reading")
f.n("err", "end", "SHT3X_ERR_CRC", review="new")
f.n("buserr", "end", "SHT3X_ERR_BUS")
f.n("out", "data", "sht3x_reading_t", detail="`{ int32_t t_cdeg; int32_t rh_cpct; }`")
f.e("start", "trig"); f.e("trig", "i2c", "uses", "write"); f.e("trig", "wait"); f.e("wait", "read")
f.e("read", "i2c", "uses", "read"); f.e("read", "crc"); f.e("crc", "conv", "flow", "yes"); f.e("crc", "err", "flow", "no")
f.e("conv", "out", "data"); f.e("conv", "ok"); f.e("read", "buserr", "flow", "NACK")
f.done()
derived_overview("fw.drv.sht3x"); derived_interfaces("fw.drv.sht3x"); derived_requirements("fw.drv.sht3x")
derived_tests("fw.drv.sht3x"); derived_anatomy("fw.drv.sht3x")

# scheduler runtime (states, tasks, isr)
f = F("fw.sched", "runtime", "runtime", "Scheduler loop", "Cooperative run loop: events first, then due tasks, then sleep.", direction="DOWN")
f.n("boot", "state", "Idle", tags=["initial"], detail="Waiting for the next tick or event.")
f.n("tick", "isr", "SysTick ISR (1 ms)", detail="Increments tick; never calls tasks.", source=["src/sched.c"])
f.n("ev", "event", "event queued")
f.n("drain", "state", "Drain event queue")
f.n("due", "state", "Run due periodic tasks")
f.n("sleep", "state", "WFI sleep")
f.n("q", "store", "Event ring buffer (16)", detail="Lock-free SPSC; ISR producer, loop consumer.", style={"shape": "queue", "accent": "amber"})
f.e("tick", "ev", "event"); f.e("ev", "q", "data"); f.e("boot", "drain", "event", "wake"); f.e("q", "drain", "data")
f.e("drain", "due"); f.e("due", "sleep"); f.e("sleep", "boot", "event", "irq")
f.done()
derived_overview("fw.sched"); derived_interfaces("fw.sched")

# thermo product runtime (big, groups, reviews)
f = F("thermo-alarm", "runtime", "runtime", "Product runtime", "Boot, compose, then a 1 s sampling task and a button ISR feed the alarm state machine.", direction="RIGHT")
f.n("g_boot", "group", "Boot & composition")
f.n("g_loop", "group", "Mission")
f.n("rst", "start", "Reset", group="g_boot")
f.n("clk", "step", "Clocks, watchdog", group="g_boot", source=["board/board_b.c"])
f.n("hal", "step", "Instantiate HAL for board B", group="g_boot", module="thermo.board")
f.n("compose", "step", "Compose drivers: inject i2c1 into SHT3x, pins into RGB LED", group="g_boot",
    detail="The **composition root**. The product decides which concrete implementation satisfies each `requires`.", source=["app/main.c"])
f.n("selftest", "step", "LED self-test R→G→B", group="g_boot", review="new")
f.n("sample", "task", "Sample task · every 1000 ms", group="g_loop", detail="period: 1000 ms", source=["app/app.c"])
f.n("sensor", "module", "SHT3x driver", group="g_loop", module="fw.drv.sht3x", facet="fw.drv.sht3x#runtime", status="failed")
f.n("valid", "decision", "Reading valid?", group="g_loop", review="changed", doc=doc("thermo-alarm", "runtime", "valid", """
**Changed in WI-0003.** Three consecutive failures → *sensor fault*.
A single good reading clears the counter.
"""))
f.n("sm", "module", "Alarm state machine", group="g_loop", module="thermo.app.alarm", status="verified")
f.n("btn", "isr", "Button EXTI (falling edge)", group="g_loop")
f.n("ack", "event", "ACK", group="g_loop")
f.n("led", "module", "RGB LED driver", group="g_loop", module="fw.drv.rgbled", status="partial")
f.n("fault", "state", "Sensor fault: blue blink", group="g_loop", review="changed")
f.n("wdg", "task", "Watchdog feed · every 250 ms", group="g_loop")
f.n("sched", "interface", "scheduler", module="fw.sched")
f.e("rst", "clk"); f.e("clk", "hal"); f.e("hal", "compose"); f.e("compose", "selftest"); f.e("selftest", "sched", "uses", "sched_run")
f.e("sched", "sample", "event", "1 s"); f.e("sched", "wdg", "event", "250 ms")
f.e("sample", "sensor", "uses", "measure"); f.e("sensor", "valid", "data", "reading"); f.e("valid", "sm", "flow", "yes")
f.e("valid", "fault", "flow", "3× no"); f.e("btn", "ack", "event"); f.e("ack", "sm", "event"); f.e("sm", "led", "uses", "colour")
f.e("fault", "led", "uses", "blue")
f.done()
derived_overview("thermo-alarm"); derived_requirements("thermo-alarm"); derived_tests("thermo-alarm"); derived_anatomy("thermo-alarm")

# fw-platform toolchain + docs (authored), overview derived
f = F("fw-platform", "toolchain", "toolchain", "Toolchain", "How the platform builds and tests, on host and on target.", direction="RIGHT")
f.n("cmake", "tool", "cmake -S . -B build -G Ninja", detail="Configures host or target via toolchain file.")
f.n("ninja", "tool", "cmake --build build")
f.n("gcc", "tool", "arm-none-eabi-gcc 13.2")
f.n("hostcc", "tool", "cc (host)")
f.n("ctest", "tool", "ctest --test-dir build --output-on-failure")
f.n("elf", "artifact", "build/thermo.elf")
f.n("flash", "tool", "openocd -f board_b.cfg -c 'program build/thermo.elf verify reset exit'")
f.n("engine", "module", "devkit verify", module="engine.cli", status="none")
f.n("tr", "store", "traveler.json")
f.e("cmake", "ninja"); f.e("ninja", "gcc", "uses", "target"); f.e("ninja", "hostcc", "uses", "host"); f.e("hostcc", "ctest")
f.e("gcc", "elf", "data"); f.e("elf", "flash"); f.e("engine", "ctest", "uses", "runs"); f.e("ctest", "tr", "data", "DEVKIT-TC lines")
f.done()
f = F("fw-platform", "docs", "docs", "Docs", direction="DOWN")
f.n("readme", "doc", "README.md", source=["README.md"])
f.n("port", "doc", "Porting guide: implementing the HAL for a new carrier board", source=["docs/porting.md"])
f.n("style", "doc", "C style and the no-heap rule", source=["docs/style.md"])
f.e("readme", "port", "traces"); f.e("readme", "style", "traces")
f.done()
derived_overview("fw-platform"); derived_interfaces("fw-platform"); derived_anatomy("fw-platform")

# viewer facets (authored) mirror viewer/facets/*.facet.yaml
f = F("viewer", "ui", "overview", "UI regions", "The regions of the viewer and the one store they share.", direction="RIGHT")
# style hints (SPEC §3, DIA-11); "hdr" carries an unknown shape the viewer must ignore
STYLE = {"canvas": {"shape": "rounded", "icon": "globe"}, "pal": {"shape": "pill", "icon": "terminal"},
         "store": {"shape": "cylinder", "accent": "teal", "icon": "database"}, "model": {"shape": "document", "accent": "sand", "icon": "file"},
         "insp": {"accent": "lime"}, "hdr": {"shape": "blob"}, "top": {"shape": "cloud", "accent": "amber"}}
for nid, kind, lab in [("top", "step", "Top bar"), ("pills", "step", "Facet switcher"), ("hdr", "step", "Module header"),
                       ("canvas", "step", "Canvas"), ("insp", "step", "Inspector"), ("rail", "step", "Module tree"),
                       ("pal", "step", "Command palette"), ("store", "store", "Zustand store"), ("model", "data", "model.json")]:
    f.n(nid, kind, lab, style=STYLE.get(nid))
for a in ["top", "pills", "hdr", "canvas", "insp", "rail", "pal"]:
    f.e(a, "store", "uses")
f.e("model", "store", "data", "load")
f.done()
derived_overview("viewer"); derived_anatomy("viewer")

# remaining derived
for mid in ORDER:
    m = MODULES[mid]
    if mid in ("thermo.docs",):
        continue  # zero facets edge case
    have = {x["id"] for x in m["facets"]}
    if "overview" not in have:
        derived_overview(mid)
    if "interfaces" not in have:
        derived_interfaces(mid)
    if "requirements" not in have:
        derived_requirements(mid)
    if "tests" not in have:
        derived_tests(mid)
    if "anatomy" not in have and mid != "workspace":
        derived_anatomy(mid)
derived_work()


def derived_system():
    """SPEC §3.1 `system` (DIA-14): the whole workspace on one canvas, as the engine derives it."""
    f = F("workspace", "system", "system", "System", derived=True, direction="RIGHT",
          summary="The whole workspace on one canvas: repos, their containers and modules, wired by the interfaces they use (derived).")
    leaves = []

    def walk(mid, group=None):
        m = MODULES[mid]
        data = {"kind": m["kind"], "layer": m["layer"], "provides": [p["id"] for p in m["provides"]],
                "requires": [r["interface"] for r in m["requires"]], "implements": m["implements"],
                "tests": {"pass": sum(1 for t in m["tests"] if t["result"] == "pass"), "total": len(m["tests"])}}
        if REPO_VERSION.get(mid):
            data["version"] = REPO_VERSION[mid]
        if m["parent"] == "workspace":
            data["repo"] = True
        if m["children"]:
            f.n("box:" + mid, "group", m["title"], module=mid, status=m["status"], group=group, data=data)
            for c in sorted(m["children"]):
                walk(c, "box:" + mid)
        else:
            f.n("mod:" + mid, "module", m["title"], module=mid, status=m["status"], group=group, detail=m["summary"] or None, data=data)
            leaves.append(mid)
    for c in sorted(MODULES["workspace"]["children"]):
        walk(c)
    impl = {}
    for mid, m in MODULES.items():
        for ref in m["implements"]:
            impl.setdefault(ref, []).append(mid)
    box = lambda mid: ("box:" if MODULES[mid]["children"] else "mod:") + mid
    for mid in leaves:
        for r in MODULES[mid]["requires"]:
            ref = r["interface"]
            targets = impl.get(ref) or ([ref.split("#")[0]] if ref.split("#")[0] in MODULES else [])
            for t in targets:
                if t != mid and t != "workspace":
                    f.e("mod:" + mid, box(t), "uses", ref.split("#")[-1])
    f.done()


derived_system()

# 40+ node facet: thermo-alarm requirements has 16 req + 24 tests = 40; add the engine anatomy too.

# order: authored first, then derived in §3.1 order
DORDER = ["overview", "interfaces", "requirements", "tests", "anatomy", "system", "work"]
for m in MODULES.values():
    auth = [x for x in m["facets"] if not x["derived"]]
    der = sorted([x for x in m["facets"] if x["derived"]], key=lambda x: DORDER.index(x["id"]) if x["id"] in DORDER else 99)
    m["facets"] = auth + der
    df = m.pop("default_facet", None)
    ids = [x["id"] for x in m["facets"]]
    m["defaultFacet"] = df if df in ids else (auth[0]["id"] if auth else ("overview" if "overview" in ids else (ids[0] if ids else "")))

# layout for sht3x runtime (authored positions) to exercise facet.layout
rt = next(x for x in MODULES["fw.drv.sht3x"]["facets"] if x["id"] == "runtime")
xs = {"start": (0, 120), "trig": (220, 120), "i2c": (480, 0), "wait": (480, 120), "read": (720, 120), "buserr": (720, 280),
      "crc": (980, 120), "conv": (1220, 60), "err": (1220, 220), "ok": (1480, 60), "out": (1480, -60)}
rt["layout"] = {k: {"x": v[0], "y": v[1]} for k, v in xs.items()}

# ---------------- module READMEs (ModuleView.readme)
READMES = {
    "fw.drv.sht3x": """# SHT3x driver

Reads temperature and humidity from a Sensirion SHT3x over an injected I2C bus.

## Interface

| call | returns |
|---|---|
| `sht3x_init(bus, tick)` | `SHT3X_OK` or `SHT3X_ERR_BUS` |
| `sht3x_measure(dev, &out)` | `SHT3X_OK`, `SHT3X_ERR_CRC`, `SHT3X_ERR_BUS` |

## Test

`ctest -R sht3x` on host (fakes for `i2c_bus` and `tick`); the `hw` env is a manual procedure.

![wiring](docs/wiring.svg)
""",
    "fw-platform": """# Firmware platform

Pieces, no mission: HAL interfaces, drivers, a scheduler and a host port. Products compose them.

- `hal/` — interfaces only
- `drivers/` — one module per chip
- `sched/` — cooperative scheduler
""",
    "engine": """# Engine

Turns module files into `model.json`: scan, hash, derive facets, validate. Serves the HTTP API and the MCP server.
""",
    "thermo-alarm": """# Thermo alarm

Product: samples an SHT3x once a second and drives an RGB LED alarm. The composition root is `app/main.c`.
""",
    "fw.sched": """# Cooperative scheduler

Events first, then due periodic tasks, then `WFI`. Tasks never block.
""",
}
for k, v in READMES.items():
    MODULES[k]["readme"] = v

# ---------------- feedback (SPEC §2.5), oldest first
FEEDBACK = [
    {"id": "FB-20261215-5a90", "at": "2026-12-15T09:12:00Z", "by": "human", "module": "workspace", "facet": "overview", "block": "viewer",
     "text": "Say what the viewer reads and what it never writes.", "status": "resolved",
     "resolution": "Viewer README now states: reads model.json only; writes feedback and drafts through the API.",
     "resolved_at": "2026-12-15T11:40:00Z", "resolved_by": "agent"},
    {"id": "FB-20261216-1e44", "at": "2026-12-16T14:03:00Z", "by": "human", "module": "fw.sched",
     "text": "The README does not say what happens when a task overruns its period.", "status": "open"},
    {"id": "FB-20261217-9b2e", "at": "2026-12-17T08:30:00Z", "by": "human", "module": "fw.drv.sht3x", "facet": "runtime", "block": "wait",
     "text": "15 ms is only for high repeatability — say so.", "status": "resolved",
     "resolution": "Doc now says 15 ms covers high repeatability; medium needs 6 ms.", "resolved_at": "2026-12-17T10:02:00Z", "resolved_by": "agent"},
    {"id": "FB-20261218-0a1f", "at": "2026-12-18T10:00:00Z", "by": "human", "module": "fw.drv.sht3x", "facet": "runtime", "block": "crc",
     "text": "Decide the CRC failure policy: drop both words, or only the bad one?", "status": "open"},
    {"id": "FB-20261218-3c07", "at": "2026-12-18T10:05:00Z", "by": "human", "module": "fw.drv.sht3x", "facet": "runtime", "block": "crc",
     "text": "Link the datasheet section for the CRC polynomial.", "status": "open"},
    {"id": "FB-20261218-77d0", "at": "2026-12-18T16:20:00Z", "by": "human", "module": "thermo-alarm", "facet": "runtime", "block": "valid",
     "text": "Three failures in a row, or three within a window?", "status": "open"},
]

# ---------------- one facet with a draft (SPEC §3.2): insert a watchdog check before sleep
sched_rt = next(x for x in MODULES["fw.sched"]["facets"] if x["id"] == "runtime")
sched_rt["draft"] = {
    "devkit": 1, "facet": "runtime", "updated": "2026-12-18T17:00:00Z", "by": "human",
    "nodes": [
        {"op": "add", "id": "d-1", "kind": "step", "label": "Check watchdog budget",
         "text": "If the loop took longer than 200 ms, log it before sleeping.", "x": 360, "y": 330},
        {"op": "edit", "id": "sleep", "label": "WFI sleep until next IRQ"},
    ],
    "edges": [
        {"op": "add", "id": "de-1", "from": "due", "to": "d-1", "label": "then"},
        {"op": "add", "id": "de-2", "from": "d-1", "to": "sleep"},
        {"op": "remove", "id": "due->sleep:flow"},
    ],
}

# ---------------- the docs tree (SPEC §5.4, DOC-14): workspace groups, repo trees, Unsorted
def leaf(mid, tree, title=None, path=None, markdown=None):
    m = MODULES[mid]
    out = {"kind": "doc", "path": path or (m["path"] + "/README.md"), "title": title or m["title"], "module": mid, "tree": tree}
    if markdown is not None:
        out["markdown"] = markdown
    return out


def grp(id, tree, title, children):
    return {"kind": "group", "id": id, "title": title, "tree": tree, "children": children}


BRINGUP = "# SHT3x bring-up\n\nPower the board, run the host port, then flash and watch the LED."
DOCS = [
    grp("development", "workspace", "Development", [
        grp("test", "workspace", "Test", [leaf("fw.drv.sht3x", "workspace", "SHT3x bring-up", "core/drivers/sht3x/bringup.md", BRINGUP)]),
        grp("build", "workspace", "Build", []),
    ]),
    grp("", "fw-platform", MODULES["fw-platform"]["title"], [
        leaf("fw-platform", "fw-platform"),
        grp("drivers", "fw-platform", "Drivers", [leaf("fw.drv.sht3x", "fw-platform"), leaf("fw.sched", "fw-platform")]),
    ]),
    grp("", "thermo-alarm", MODULES["thermo-alarm"]["title"], [leaf("thermo-alarm", "thermo-alarm")]),
    grp("", "foundation", MODULES["foundation"]["title"], []),
    grp("", "engine", MODULES["engine"]["title"], []),
    grp("", "viewer", MODULES["viewer"]["title"], []),
    grp("unsorted", None, "Unsorted", [leaf("engine", None)]),
]

model = {
    "devkit": 1,
    "generatedAt": "2026-12-18T23:00:00Z",
    "workspace": {"name": "devkit", "title": "Dev Kit — sample workspace",
                  "summary": "Firmware platform, a product, the engine and this viewer.", "root": "workspace",
                  "repos": [{"id": r, "path": MODULES[r]["path"], "module": r, "version": REPO_VERSION.get(r), "versions": [REPO_VERSION[r]] if REPO_VERSION.get(r) else [], "work": None}
                            for r in MODULES["workspace"]["children"]],
                  "devkit": {"foundation": "foundation", "installed": {"path": "devkit", "version": "0.4.0"}, "engine": {"path": "devkit/engine", "version": "0.4.0"}, "same": True}},
    "modules": {k: MODULES[k] for k in ORDER},
    "work": {"items": ITEMS, "releases": RELEASES},
    "feedback": FEEDBACK,
    "docs": DOCS,
    "diagnostics": [
        {"level": "error", "code": "unresolved-interface", "message": "thermo.board requires fw.port.stm32#hal, which no module provides.", "module": "thermo.board"},
        {"level": "error", "code": "test-failed", "message": "SHT3X-TC-003 failed on host (closure matches).", "module": "fw.drv.sht3x"},
        {"level": "warn", "code": "stale-verification", "message": "thermo-alarm host record was made against an older closure.", "module": "thermo-alarm"},
        {"level": "warn", "code": "no-facets", "message": "thermo.docs has no facets.", "module": "thermo.docs"},
        {"level": "info", "code": "derived", "message": "41 facets derived from manifests."},
    ],
}
for m in MODULES.values():
    m.setdefault("description", None)
    if m["description"] is None:
        del m["description"]

with open(OUT, "w") as fh:
    json.dump(model, fh, indent=1, ensure_ascii=False)
n = sum(len(m["facets"]) for m in MODULES.values())
big = max((len(f["nodes"]), m["id"] + "#" + f["id"]) for m in MODULES.values() for f in m["facets"])
print(f"wrote {OUT}: {len(MODULES)} modules, {n} facets, biggest {big}")
