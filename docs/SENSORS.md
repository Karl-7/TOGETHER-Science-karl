# Sensors and inputs

Every lab reads one physical quantity through the input layer in `apps/web/src/props/`. A lab declares what it needs (`input.kind` in its LabSpec); the layer decides where the number comes from.

## useProp(kind, options)

```ts
import { useProp } from '../props';
const distance = useProp('distance');   // { value, unit, normalized, source, ready, ... }
```

- Kinds (`PropKind` in `props/types.ts`): `distance tilt pourRate shake sound pitch temperature co2 moisture knob button button2`.
- `button` is button 1 and `button2` the second button of the 14-port Big Kit (port 11, `button2.pressed`, below). Both are 1 while held and 0 when released; the phone cannot supply either, so a lab gives touch a way to do the same.
- `normalized` is 0..1 over the sensible range of the kind; `value` and `unit` are the physical reading.
- `read()` returns the latest values without a React render, for canvas loops.

### Sources

| Source | What it is |
|---|---|
| `kit` | A real sensor board, through the Python bridge (below) or Web Serial in desktop Chrome and Edge. |
| `phone` | The phone's own sensors: motion for tilt and shake, the microphone for sound and pitch (`phoneHub.ts`, `phoneNeeds.ts`). iOS asks for a tap first (`requestPhone`). |
| `touch` | A drag on the stage, always available (`setTouch(v)`, 0..1). |

With no choice made, the order is kit, then phone, then touch (`resolve.ts`). `select(source)` lets the user pick. `SourcePill` shows which source is active, so a learner always knows whether a number is measured.

### Honesty rule

The kit source only returns a value when real samples for that kind arrived within the freshness window (`kitRead.ts`, `kitHub.ts`). It never invents one. When the bridge runs a simulation, its samples are **ignored** and the state is reported as `simulated` (`useKitStatus.ts`), never displayed as the kit. Keep this behaviour for any new sensor.

## The Python bridge

`bridge/bridge.py` reads a board on USB, converts each packet into protocol samples using the channel registry (`registry/modules/*.json`), and serves them on `ws://127.0.0.1:8787` as JSON `BridgeMessage`s (`packages/protocol`). It accepts only allow-listed browser origins. The app sends `BridgeCommand`s back (for example the LED colour).

```bash
npm run bridge                      # board on USB
python bridge/bridge.py --simulate  # labelled synthetic data, ignored by the app as a kit
```

Full options and the wire protocol: [bridge/README.md](../bridge/README.md).

### The Hands-on Lab board (`firmware/labbase`)

The 14-port Big Kit firmware (documented, untested on hardware) feeds the existing kit channels from one telemetry line: `tof.min_distance`, `tof.zones` (8x8, while the depth picture is on), `imu.accel`, `imu.gyro`, `imu.pitch`, `imu.roll`, `imu.tilt`, `imu.shake`, `knob.position`, `knob.pressed`, `button.pressed` (button 1) and `button2.pressed` (button 2, a channel of the `labbase` descriptor: bit 1 of `down_mask` and the presses of button 2, so a tap shorter than one line still arrives as 1 then 0), plus `labbase.raw` (all 15 numbers, 14 from older firmware, for the Hands-on Lab host). Run the bridge with `--firmware-name labbase`, or connect over Web Serial: both use the same decoding (`bridge/bridge.py`, `packages/runtime/src/labbase.ts`). Output goes through `sendFx(value)` in `props/kitLink.ts` (the bridge's `fx` command, or Web Serial writes when no bridge is open); the grammar is checked before anything is sent. Button and knob channels are sent on a change, which is what `kitHub.sticky` expects.

### When the app connects to the bridge

A visit without a kit makes no connection to `127.0.0.1`, so the console stays clean and the browser never asks the visitor for local network access.

- **Hosted site.** The app looks for the bridge after the user presses **Connect kit** on a play page, and keeps looking for the rest of the visit. In desktop Chrome and Edge the same press also tries USB.
- **Dev server and preview** (`npm run dev`, `vite preview`). The page asks its own server whether the bridge is listening (`GET /__bridge-status`) and connects on its own when it is. Start the bridge first, or reload the page after starting it.

New code that talks to the bridge goes through `apps/web/src/state/bridgeAccess.ts`: check `bridgeAllowed()` before opening a socket, and call `requestBridge()` from the user action that asks for the kit.

## Adding a new sensor kind, end to end

1. **Registry and bridge.** Describe the module and its channels in `registry/modules/<module>.json` (for example a channel `ph.value`). The bridge turns board packets into samples for those channels; extend `bridge/bridge.py` only if the board's packet format is new, and add a case in `bridge/test_bridge.py`.
2. **Prop kind.** In `apps/web/src/props/types.ts` add the name to `PropKind`. In `props/config.ts` add its range, unit and whether the phone can provide it (`KIND_CONFIG`). In `props/kitRead.ts` list its channels in `KIT_CHANNELS` and read them in `readKit`, returning `undefined` unless fresh and valid.
3. **Phone fallback.** If the phone can approximate it, read it in `props/phoneHub.ts` / `phoneNeeds.ts`; otherwise mark the kind as not phone-capable so touch takes over.
4. **Touch fallback.** Nothing to do: touch maps a drag to 0..1 over the kind's range.
5. **LabSpec.** Add the name to `INPUT_KINDS` in `packages/labspec/src/types.ts` (and the generator prompt in `packages/labgen/src/prompt.ts` and schema if it lists kinds), then map the LabSpec kind to the prop kind where the lab player calls `useProp`. Labs then declare `"input": {"kind": "<new>", ...}`.
6. **Tests and checks.** Add unit tests next to the prop code (see `props/props.test.ts`), then run `npm run typecheck && npm test && npm run lab:validate`.
