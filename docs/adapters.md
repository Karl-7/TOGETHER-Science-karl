# Adding an instrument module

An Atech module becomes usable in experiments when the capability registry describes it. The registry is data, one JSON file per module in [`registry/modules`](../registry/modules), so supporting a new module means writing a description and checking it against real output, not changing the app. The compiler reads these files to decide whether an experiment can run, the bridge and the runtime read them to turn wire packets into samples, and the Kits space reads them to show what a school's modules make possible.

This page walks through adding a module, using the distance sensor ([`registry/modules/distance_sensor.json`](../registry/modules/distance_sensor.json)) as the example.

## 1. Collect the facts from the SDK

Start from what the vendor documents, and keep a copy of it next to the description so every claim can be traced.

```bash
python -m venv .venv-atech
.venv-atech/Scripts/python -m pip install --pre atech      # Windows; use .venv-atech/bin/python elsewhere
.venv-atech/Scripts/atech list-modules --json
.venv-atech/Scripts/atech info distance_sensor --json > registry/raw/info-distance_sensor.json
```

The raw output records event names, units, I2C details and documented rates. The existing descriptors cite their raw file in `notes`.

## 2. Write the ModuleDescriptor

A descriptor is a `ModuleDescriptor` from [`packages/protocol`](../packages/protocol/src/index.ts). Its JSON Schema is [`docs/schema/module-descriptor.schema.json`](schema/module-descriptor.schema.json), so you can validate it with any JSON Schema tool before running anything else.

```json
{
  "id": "distance_sensor",
  "vendor": "Atech",
  "name": "Distance Sensor (VL53L5CX 8x8 ToF)",
  "ports": 1,
  "channels": [
    {
      "id": "tof.min_distance",
      "label": "Nearest distance",
      "quantity": {
        "kind": "length",
        "unit": "mm",
        "frame": "sensor",
        "semantics": "distance from the sensor window to the closest target in any of the zones"
      },
      "shape": "scalar",
      "range": [0, 4000],
      "resolution": 1,
      "rateHz": 2.0,
      "calibrationRequired": false,
      "evidence": "measured-on-configuration",
      "cautions": [
        "32767 is the out-of-range sentinel (nothing in range), not a distance; ...",
        "Closest object anywhere in the field of view: a hand, the table edge or a wall can win over the intended target."
      ]
    }
  ],
  "eventKeys": {
    "tof.min_distance": "<instance>_min_distance",
    "tof.zones": "<instance>_zones"
  },
  "status": "tested",
  "notes": ["Source: atech info distance_sensor --json (atech 1.0.0a16), raw copy in registry/raw/info-distance_sensor.json"]
}
```

| Field | What to put there |
|---|---|
| `id` | The module id from `atech list-modules`. |
| `name`, `vendor`, `ports` | As documented. `vendor` defaults to Atech and `ports` to 1. |
| `channels[].id` | A stable, namespaced id, `<namespace>.<name>` in lower snake case (`tof.min_distance`, `climate.temperature`). Experiments refer to these ids, so they never change once published. |
| `channels[].quantity` | The quantity kind, the unit, the frame for positions and vectors, and a plain sentence on what the number means. The unit is the one the app should use, which is not always the wire's spelling (the AHT20 sends `C`, and its descriptor says `degC`). |
| `channels[].shape` | `scalar`, `vector3`, `grid` (with `gridShape`), `waveform` or `event`. |
| `range`, `resolution`, `rateHz` | Documented values, or measured ones with evidence. |
| `channels[].evidence` | `documented` (from the vendor), `measured-on-configuration` (measured on a stated board and firmware, with the file in `evidence/`), or `unknown`. A rate marked `unknown`, or missing, makes the compiler ask for a hardware test (`RATE_UNVERIFIED`). |
| `calibrationRequired` | `true` when values cannot be trusted until calibrated on the station. The compiler then reports `CALIBRATION_REQUIRED` and readiness becomes `needs-calibration`. |
| `cautions` | Pitfalls a teacher must know. Each one is shown as a `CHANNEL_CAUTION` tip wherever the channel is used. |
| `eventKeys` | Which firmware event key feeds each channel. See below. |
| `status` | `tested` (verified on a real board), `documented-untested` or `planned`. |
| `notes` | Wire details and sources. |

Then add the module to [`registry/index.json`](../registry/index.json) with its id, name, status, file and channel ids.

## 3. Map event keys to channels

Atech firmware sends one newline-delimited JSON packet per reading.

```json
{"type":"event","payload":{"event_type":"sensor","key":"distance_min_distance","value":18,"unit":"mm","source":"distance_sensor"}}
```

The `key` is built from the module's instance name on the board (here `distance`) and the reading's name. Instance names differ between projects, so `eventKeys` uses the placeholder `<instance>` and the same descriptor works on any board.

```json
"eventKeys": {
  "tof.min_distance": "<instance>_min_distance",
  "tof.zones": "<instance>_zones"
}
```

Both readers apply the same mapping. The runtime (`buildKeyMapping` in [`packages/runtime/src/registry.ts`](../packages/runtime/src/registry.ts)) turns each pattern into a regular expression and, when two modules could match a key, prefers the one whose id equals the packet's `source`. The bridge learns instance names from the board's boot report or from `--module distance_sensor:distance:4` on the command line, and falls back to the same templates for keys from undeclared instances. A key that matches nothing is counted and logged once, never guessed at.

Normalization also applies what the descriptor says about the channel. A scalar outside `range` is flagged `out-of-range`, and the distance sensor's `32767` sentinel is flagged `out-of-range` and `invalid` so it is never plotted as a distance. A grid arrives as a flat row-major array or as `{rows, cols, values}`, and zones with no valid target become `null`. When a packet carries device time (`t_ms`) and a frame counter (`frame`), as the [`firmware/stream-tof`](../firmware/stream-tof) profile sends, those take precedence over host receive time, because timing experiments such as the pendulum need per-sample times good to a few milliseconds.

## 4. Check it

Four checks apply today.

1. **Schema.** `npm run exp:validate` loads every file in `registry/modules` before compiling experiments. A file that is not a valid descriptor is reported as `REGISTRY_INVALID` and skipped.
2. **Experiments.** The same command compiles every experiment against the registry, so a renamed channel or a slower declared rate shows up immediately in the experiments that depend on it.
3. **What it unlocks.** In the app, the Kits space has an Add a module panel. Paste the descriptor to see its checks and which library experiments it would make runnable, before adding it to the registry on that device.
4. **Measured rates.** Record a capture and let the bridge compute rate, jitter and gap statistics. Put the result in `evidence/hardware/` and cite it in the channel's cautions or notes before marking its evidence `measured-on-configuration`.

   ```bash
   python bridge/bridge.py --source serial --port <PORT> --record fixtures/recorded/<date>-<module>-<what>.ndjson --duration 60 --evidence evidence/hardware/<date>-<module>-rate.json
   python bridge/bridge.py --analyze fixtures/recorded/<file>.ndjson --evidence evidence/hardware/<file>-rate.json
   ```

The conformance suite in [`packages/conformance`](../packages/conformance/src) runs all of this in one command.

```bash
node --import tsx scripts/conformance.mjs --descriptor registry/modules/<id>.json   --capture fixtures/recorded/<file>.ndjson --out evidence/conformance/<name>.json
```

Without `--capture` it checks the description alone. The static checks cover the schema, that channel ids are unique and namespaced, that each unit parses and fits its quantity kind, that ranges and rates are sensible, that every event key points at a declared channel and uses `<instance>`, that known pitfalls carry a caution (die temperature is not air temperature, acceleration includes gravity, a microphone level is uncalibrated), and that a module marked `tested` has measured evidence. With a capture, it replays the recording through the runtime and measures each channel's real rate with a 95% confidence interval, interval percentiles, gaps, duplicates, sequence jumps, clock regressions and the share of the declared range actually exercised, and fails when the measured rate does not reproduce the declared one. It ends with the coverage impact, meaning which library experiments the module makes runnable at its declared rates and at its measured ones. The command exits with status 1 when any check fails. Use `--synthetic` for a generated capture, so the report never presents it as a measurement.

## 5. Use it in an experiment

Once the descriptor is in the registry, experiments can require its channels by id.

```yaml
apparatus:
  requires:
    - id: air
      accepts: [climate.temperature]
      why: Air temperature next to the sample.
variables:
  - id: temperature
    label: Air temperature
    quantity: temperature
    unit: degC
    role: observed
    source: { kind: channel, capability: climate.temperature }
```

See [experiments.md](legacy/experiments.md) for the rest of the manifest.

## The bridge protocol

The bridge ([`bridge/bridge.py`](../bridge/bridge.py)) reads a board over USB serial, replays a recording, or generates a labelled synthetic rehearsal, and serves normalized samples on `ws://127.0.0.1:8787`. It listens on 127.0.0.1 only, and accepts browser connections only from an exact allowlist of origins (the app's dev and preview servers on ports 5180 and 5181, the hosted app, and any origin named with `--allow-origin`), so no other web page can read the board through the browser. Messages are JSON text, defined by `BridgeMessage` and `BridgeCommand` in the protocol ([schema](schema/bridge-message.schema.json), [commands](schema/bridge-command.schema.json)).

### Bridge to app

| Message | When | Contents |
|---|---|---|
| `hello` | On connect, and again when the station changes | `bridgeVersion`, `protocol`, and a `StationProfile` (or `null` until the first module is known) |
| `status` | On connect and every second | `state` (a station state), optional `detail`, and `observedRateHz` per channel over the last few seconds |
| `samples` | Every batching interval (50 ms by default) | An array of `Sample` objects received since the last batch |
| `log` | On command results and warnings | `level` (`info`, `warn` or `error`) and `message` |

```json
{"type":"samples","samples":[{"stationId":"station-1","channelId":"tof.min_distance","seq":412,"t":27.731,"clockDomain":"device-monotonic","hostReceivedAt":1764886000123,"value":183,"unit":"mm","source":"physical-live","quality":["ok"]}]}
```

### App to bridge

| Command | Effect |
|---|---|
| `{"type":"describe"}` | Sends `hello` and `status` again. |
| `{"type":"start","runId":"r1","channels":["tof.min_distance"]}` | This client receives only those channels (all of them when the list is empty), each sample tagged with `runId`. |
| `{"type":"stop","runId":"r1"}` | Ends that run for this client. |
| `{"type":"indicate","state":"ready"}` | `ready`, `recording`, `done` or `off`. Shown on the board only when a NeoPixel module is present, as a fixed colour. |

The command set is deliberately small. Anything else is rejected with a `log` error, and no command can upload firmware or send an arbitrary action to the board. The [bridge README](../bridge/README.md) lists every command-line option.

## Adding a transport

Every source of samples implements the `Adapter` interface in [`packages/runtime/src/adapters/base.ts`](../packages/runtime/src/adapters/base.ts) (`connect`, `describe`, `start`, `stop`, `onSamples`, `onStatus`, `close`, plus its `kind`, `source`, `status` and `stats`). The existing adapters are `BridgeAdapter`, `WebSerialAdapter`, `RecordedAdapter`, `SyntheticAdapter` and a development `HttpFeedAdapter`. Extending `BaseAdapter` gives a new transport the station state machine, stale detection, profile building and normalization through the registry, so it only has to deliver packets. An adapter declares its source kind once and every sample it emits carries it, which is how a rehearsal can never be shown as a live measurement.
