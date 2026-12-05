# Bridge

The bridge connects an Atech board on USB to the TOGETHER Science app. It reads the board's
newline-delimited JSON, turns every packet into protocol `Sample`s using the capability registry
(`registry/modules/*.json`), and serves them to the app on **`ws://127.0.0.1:8787`** as
`BridgeMessage` JSON (`packages/protocol`). The app answers with `BridgeCommand` JSON.

It listens on 127.0.0.1 only. Browser pages are accepted only from an exact allowlist of
origins: `http://localhost:5180`, `http://127.0.0.1:5180` (app dev server),
`http://localhost:5181`, `http://127.0.0.1:5181` (app preview),
`https://together-science-seven.vercel.app` (the live app), plus any `--allow-origin` values. Pages on other origins,
other localhost ports included, get HTTP 403. Local programs that send no `Origin` header (the
tests, scripts) are accepted.

## Install

Python 3.12. From the repository root:

```powershell
python -m venv .venv-atech
.venv-atech\Scripts\python -m pip install --pre -r bridge\requirements.txt
```

Dependencies: `atech` (the Atech SDK: port discovery and the action envelope), `pyserial`,
`websockets`.

## Run

```powershell
# The board on USB (default source). Without --port, the first Atech board found is used.
.venv-atech\Scripts\python bridge\bridge.py --port COM5 --module distance_sensor:tof:4 --firmware-name stream-tof --firmware-version 0.1.0

# Rehearsal with no hardware: labelled synthetic data through the same WebSocket protocol.
.venv-atech\Scripts\python bridge\bridge.py --simulate

# Replay a recording at its recorded pace (source label: physical-recorded).
.venv-atech\Scripts\python bridge\bridge.py --source replay --file fixtures\recorded\2026-12-04-distance-min-static.ndjson --loop
```

Only one program can hold a serial port. Close `atech monitor`, serial terminals and browser tabs
using Web Serial before starting the bridge on the same port.

| Option | Meaning |
|---|---|
| `--port COM5` | Serial port. Default: first port that looks like an Atech board. |
| `--module MODULE[:INSTANCE[:PORTS]]` | Declare a placed module, e.g. `distance_sensor:tof:4`. Repeatable. The board's boot report also declares modules, and unknown keys are matched to registry templates. |
| `--firmware-name`, `--firmware-version` | Go into the station profile and its configuration hash. |
| `--station-id`, `--label`, `--board` | Station profile fields (`--board` is an id from `atech list-boards`). |
| `--simulate`, `--sim-rate 15`, `--seed 1` | Synthetic rehearsal source. It streams every channel the course uses (hand-like distance, a slow tip on the IMU, microphone claps, a warming hand, CO2 breaths, soil moisture, a knob and a button), all labelled synthetic. |
| `--sim-tof-only` | With `--simulate`, only the distance sensor. |
| `--record out.ndjson` | Write every packet received, one `{"host_t", "seq", "packet"}` per line. |
| `--duration 60 --evidence out.json` | Stop after 60 s and write rate, jitter and gap statistics. |
| `--analyze a.ndjson b.ndjson --evidence out.json` | No server: statistics of existing recordings. |
| `--allow-origin https://host:port` | Allow one more browser origin, matched exactly (scheme, host, port). Repeatable. |
| `--ws-port 8787`, `--batch-ms 50` | Server port, sample batching interval. |

## What the app receives

On connect: `hello` (bridge version, protocol version, `StationProfile` or `null` until the
first module is known) and `status`. Then:

- `samples` every 50 ms with everything received since the last batch.
- `status` every second: state (`disconnected`, `connected-unverified`, `ready`, `recording`,
  `interrupted`, `recovering`) and `observedRateHz` per channel over the last 5 s.
- `hello` again when the station changes (a module or a channel appears).
- `log` for command results and warnings.

### Normalization

- **Channel ids** come from the registry `eventKeys`, e.g. `<instance>_min_distance` becomes
  `tof.min_distance`, and `<instance>_zones` becomes `tof.zones`. Units come from the registry
  (`degC`, `%RH`, `mm`, ...), not from the wire.
- **Time.** When a packet carries device time (`t_ms`, from the stream-tof firmware), `t` is in
  `device-monotonic` seconds. Otherwise `t` is `host-monotonic` (`perf_counter`, taken when the
  chunk was read from the port). `hostReceivedAt` always holds host wall time in ms, for audit only.
- **Sequence.** `seq` is the device frame counter when present, else a per-channel counter.
- **Quality flags.** `out-of-range` for the 32767 sentinel or a grid with no valid zone.
  `gap-before` when frames were skipped, the port reconnected or the board restarted its counter.
  `duplicate` for a repeated frame. `clock-regression` when device time goes backwards.
  `uncalibrated` for channels whose registry entry requires calibration.
- **Zones.** `tof.zones` becomes a `GridValue` (`rows`, `cols`, row-major `values`). A zone whose
  target status is not 5 or 9, or whose distance is 0, is `null`. Missing zones are never filled in.
- **Rehearsal.** `--simulate` samples have `source: "synthetic-fixture"`, `clockDomain: "fixture"`,
  `"synthetic": true` in `raw`, and the station is labelled "Rehearsal station (synthetic data)".
- Malformed JSON, driver log lines and over-long lines are dropped and counted. Partial lines are
  held until their newline arrives.

### Commands

| Command | Effect |
|---|---|
| `{"type":"describe"}` | Sends `hello` and `status` again. |
| `{"type":"start","runId":"r1","channels":["tof.zones"]}` | This client then gets only those channels (all when the list is empty), each sample tagged with `runId`, and status `recording`. |
| `{"type":"stop","runId":"r1"}` | Ends that run for this client. |
| `{"type":"indicate","state":"ready"}` | `ready`, `recording`, `done` or `off`. Sent to the board only when a `neopixel` module is on the station and the source is serial: `<instance>_fill` with a fixed colour, or `<instance>_clear`. The board's ack (or refusal) comes back as a `log`. Otherwise the command is ignored with a `log`. |
| `{"type":"led","r":0,"g":128,"b":255}` | Integers 0-255. Lights the whole neopixel module with that colour: `<instance>_fill {r,g,b}` (black is `<instance>_clear`), the same action the indicate states use, so the stock firmware takes any colour. At most 20 a second across all clients; a command that arrives too soon is held and the newest colour goes out when the slot opens. With no light module, or in simulate/replay (read-only sources), it does nothing and answers with one `log` (at most one a second). An ack does not prove the LEDs lit. |

| `{"type":"fx","value":"z1;m120;t440,200"}` | One output frame for the labbase firmware (below). Every `;`-separated token is checked against the firmware's grammar; one bad token, or more than 400 characters, rejects the whole command with a `log` error. Sent as the board's `fx` action only when the station has the `labbase` module and the source is serial, otherwise ignored with a `log`. One action is in flight; frames that arrive meanwhile are merged (the newest token of each kind wins, so a tone is not lost behind a motor update) and go out when the board acknowledges (or after 0.3 s, as the Hands-on Lab page does). |

Anything else is rejected with a `log` error. No command can upload firmware or send any other action.

## Streaming firmware

`firmware/stream-tof` streams every VL53L5CX frame: 8x8 zones at 15 Hz (the sensor's maximum at
8x8), in continuous ranging mode. For each frame it sends two lines:

```json
{"type":"event","payload":{"event_type":"sensor","key":"tof_zones","value":[...64 mm...],"status":[...64...],"rows":8,"cols":8,"unit":"mm","frame":412,"t_ms":27731,"source":"distance_sensor"}}
{"type":"event","payload":{"event_type":"sensor","key":"tof_min_distance","value":183,"unit":"mm","frame":412,"t_ms":27731,"source":"distance_sensor"}}
```

`frame` counts frames captured by the sensor task, so a jump means the loop missed one. `t_ms` is
`millis()` at the moment the frame was read. `status` is the VL53L5CX target status (5 and 9 =
valid; 255 = no target). `tof_min_distance` uses only valid zones and is 32767 when none is valid.

The project carries its own copy of the `distance_sensor` driver in `firmware/stream-tof/modules`
(via `modules_path`). It keeps the SDK driver's API and adds the frame counter, capture time,
target status, continuous mode and a 5 ms poll.

```powershell
$env:PATH = "$PWD\.venv-atech\Scripts;$env:PATH"
atech validate firmware\stream-tof
atech build firmware\stream-tof      # compiles only; does not touch the board
atech upload firmware\stream-tof     # flashes the board on USB (close the bridge first)
atech monitor --json                 # check the lines above arrive
```

Build output: `firmware\stream-tof\build\.pio\build\esp32-s3-devkitc-1\firmware.bin`. The logs are in
`evidence/firmware/`.

## Labbase firmware (Hands-on Lab)

`firmware/labbase` is the Hands-on Lab's 14-port firmware (knob, screen, distance, IMU, light grid, motor, two buttons, speaker). **Documented, untested: nothing has run on a board.** The bridge recognises it from `--firmware-name labbase` (or `--module labbase`), or from a boot report that lists all of the modules the registry says it places (`composes` in `registry/modules/labbase.json`). The station then carries those modules, so `led` and `indicate` work on its light grid (instance `led`).

```powershell
.venv-atech\Scripts\python bridge\bridge.py --port COM5 --board 14port --firmware-name labbase --firmware-version 0.1.0
```

Its `"s"` line (30 Hz, 15 numbers; 14 from firmware before the board drew its own screen) becomes these samples, timed by the board clock (`device-monotonic`, seconds; the 14th number is `millis`, the 15th the board's last drawing time of its screen in µs):

| Channel | Value | Emitted |
|---|---|---|
| `labbase.raw` | the numbers as sent | every line |
| `tof.min_distance` | mm; 32767 with `out-of-range` and `invalid` when the board reports nothing in range (32767 or 0) | every line |
| `imu.accel`, `imu.gyro` | `[x, y, z]` in g (rounded by the board to whole mg) and deg/s | every line |
| `imu.pitch`, `imu.roll`, `imu.tilt` | degrees from the accelerometer, as the SDK driver computes them (`atan2(ax, hypot(ay, az))`, `atan2(ay, az)`, `acos(az/\|a\|)`); left out when the acceleration is exactly zero | every line |
| `imu.shake` | 1 when \|a\| departs more than 0.8 g from 1 g, at most every 300 ms (the registry definition) | on a shake |
| `knob.position` | the knob count | on a change and on the first line |
| `button.pressed` | button 1: 1 down, 0 up (a tap shorter than one line, seen only in the press counter, gives 1 then 0) | on a change and on the first line |
| `knob.pressed` | 1 | when the knob's press counter changes |

A repeated `millis` is dropped; a `millis` that goes back means the board restarted (`clock-regression`, events start again); a jump back of more than half the 32-bit range is a wrap and is unwrapped. The `"z"` line (only while the depth picture is on) becomes `tof.zones`, an 8x8 grid with `null` for zones with no reading, timed by the latest `"s"` line. Button 2 appears only in `labbase.raw`.

`fx` tokens (`firmware/labbase/README.md`): `z0`/`z1`, `p` + 54 hex, `m` -255..255, `t<hz>,<ms>`, `v` 0..1, `r` + 6 hex, `b1`/`b2` + 6 hex, `d<6 hex><2 digits>|title(20)|big(10)|note(20)` with printable ASCII except `; | " \`, the board screen's picture `g0` or `g<K>(,<key>=<value>)*(|<m|c|s|u><text>){0,2}` (kind A-Z, up to 24 keys of 1-2 letters, values of at most 12 characters: a number with up to 3 decimals, a word a-z or 6 hex digits; text up to 26) and its events `e<name>(,<key>=<value>)*`. A value is at most 4070 characters, so that its action line fits the firmware's 4096-character line. While the board has not acknowledged a frame the next ones are merged: the newest token of each kind wins, every event is kept in order (the oldest dropped first if they would not fit one line). The browser's Web Serial path checks the same grammar (`fxError` in `packages/runtime/src/labbase.ts`) and writes the frames itself when no bridge is open. Both decoders and both validators are tested against `fixtures/labbase/*.json`.

## Tests

```powershell
.venv-atech\Scripts\python -m unittest discover -s bridge -v
```

The tests cover partial and over-long lines, malformed JSON and log lines, the 32767 sentinel,
zone status masking, frame gaps, duplicates and clock regression, key resolution, serial reading
and acks over a pyserial `loop://` port, the indicate allowlist, the labbase decoder and fx grammar, origin checks, the simulator's
labelling, recording analysis, and a full replay through the WebSocket server.

## Evidence

`evidence/hardware/2026-12-04-feed-rate.json` holds statistics computed with `--analyze` from
the recordings in `fixtures/recorded/`, made during a development board session with an earlier
tester firmware (min distance only). The station rate on stream-tof still needs measuring over serial:

```powershell
.venv-atech\Scripts\python bridge\bridge.py --port COM5 --module distance_sensor:tof:4 --firmware-name stream-tof --firmware-version 0.1.0 --duration 60 --record fixtures\recorded\<date>-stream-tof-60s.ndjson --evidence evidence\hardware\<date>-stream-tof-rate.json
```
