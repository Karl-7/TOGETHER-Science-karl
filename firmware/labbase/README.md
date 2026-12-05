# labbase firmware

The firmware of the Hands-on Lab's Big Kit (14-port board), copied unchanged from the Hands-on Lab (lab commit `5542877`).
It is flashed once; afterwards the app drives the board over USB and experiments need no re-flash.

**Status: documented-untested.** Nothing here has been built or run on a board by this repository.

## Ports

| Port | Module | Instance |
|---|---|---|
| 1, 2 | `rotary_encoder` (knob) | `knob` |
| 3, 4 | `st7735_tft` (small screen) | `scr` |
| 5 | `distance_sensor` | `dist` |
| 6 | `icm40608` (IMU) | `imu` |
| 7 | `neopixel` (3x3 light grid) | `led` |
| 9 | `dc_motor` | `mot` |
| 10, 11 | `button` | `b1`, `b2` |
| 13, 14 | `speaker` | `spk` |

## Flash

**From the app (no tools):** in Chrome or Edge on a computer, plug the board in with a data cable, open any
experiment and press **Install board firmware** (the chip icon in the lab player's top bar, or next to *Connect board*
on the hands-on bench), then pick the board. The app writes `apps/web/src/firmware/labbase.bin` at address 0 with
Espressif's esptool-js and restarts the board; it works offline once the app is installed.

That image is built from this `project.yaml` by `node scripts/firmware-image.mjs` (atech build, then the bootloader,
partition table, boot_app0 and app merged at the offsets the build reports), which also writes `labbase.json`
(size, MD5, source hash). Rebuild both whenever `project.yaml` changes; a test fails if they no longer match.

**10-port board:** pick the board in Settings (top right: Atech board, 14 or 10 ports); the installer writes its image. The 10-port image
comes from `firmware/labbase-10port`: the same code on speaker [1,2], motor 3, button 4, motion 5, light grid 6, with
stand-ins for the knob, screen, distance sensor and second button (distance reads 0, "no reading"). After changing this
`project.yaml`, run `node scripts/labbase-variant.mjs firmware/labbase-10port` and then
`node scripts/firmware-image.mjs firmware/labbase-10port`; a test fails if the variant was not regenerated.

**From a terminal:** with the Atech SDK installed (`bridge/requirements.txt`) and the bridge stopped:

```powershell
atech validate firmware\labbase
atech build firmware\labbase      # compiles only
atech upload firmware\labbase     # flashes the board on USB
```

## What it sends (30 Hz, NDJSON)

Key `"s"`: `[dist_mm, ax, ay, az (g), gx, gy, gz (deg/s), knob, down_mask, presses1, presses2, pressesKnob, magnet_mode, millis, draw_us]`.
`down_mask` bit 0 = button 1, bit 1 = button 2, bit 2 = knob push. `dist_mm` is 32767 when nothing is in range.
The acceleration is rounded to whole mg (sent as g with 3 decimals), so the line and the board's own drawing read the same numbers.
`millis` is the board clock (unsigned 32 bit). `draw_us` is how long the last drawing of the small screen took, with its push to the panel (0 before the first).

Key `"z"`, only while the depth picture is on (`z1`): 64 zone distances in mm, `row * 8 + col`, 0 = no reading.

## What it accepts

One action, `{"action":"fx","value":"<tokens>"}`, tokens separated by `;`:

| Token | Meaning |
|---|---|
| `z0` / `z1` | depth picture off (4x4, 30 Hz) / on (8x8, 15 Hz) |
| `p<54 hex>` | 3x3 light grid, 9 pixels of `RRGGBB` |
| `m<-255..255>` | motor speed |
| `t<hz>,<ms>` | tone; `t0,0` stops, `ms` 0 or less plays until stopped |
| `v<0..1>` | speaker volume (tones and sound effects alike) |
| `s<name>(,l=<0..100>)?(,s=<0..100>)?` | a sound effect synthesized on the board, level `l` (default 100) and size `s` (default 50: bigger sounds lower and slower). Played once: `drip` `splash` `pop` `clink` `thud` `whoosh`. Sounding at the level last sent until `l=0`: `pour` `bubble` `fizz` `hiss` `crackle` `flame` `scrape`; they stop when the page is gone (1.5 s without an action) |
| `r<RRGGBB>` | knob ring colour |
| `b1<RRGGBB>` / `b2<RRGGBB>` | button lights |
| `d<RRGGBB><LL>\|<title>\|<big>\|<note>` | small screen text: vessel colour, level `00`..`99`, texts of at most 20, 10 and 20 characters (printable ASCII without `; \| " \`) |
| `g<K>(,<key>=<val>)*(\|<k><text>){0,2}` | a picture of kind `K` held on the small screen (`V` vessel, `F` field, `P` gas), drawn by the board with its own tilt, distance and clock; up to 24 keys of 1-2 letters, values of at most 12 characters, up to two lines of a kind letter (`m c s u`) and 26 characters; `g0`: no picture, the text again |
| `e<name>(,<key>=<val>)*` | a one-shot event the picture animates (`edrop,n=,r=`) |

The speaker's sounds, tone included, come from one small synthesizer (`lab_sfx` in `project.yaml`, 16 kHz, filtered
noise, decaying sines, random bubble and click trains; no audio files) in a task of its own on core 0, so the telemetry
and the drawing on core 1 do not wait for it; it adds about 50 ms of latency. The page's copy of it
(`apps/web/src/experiences/_handson/host/sfx.ts`) plays the same sounds on the laptop; a test compiles the C and
compares the two.

An action line is at most 4096 characters (the SDK's line buffer), so a value is at most 4070. The board acknowledges each action; wait for the ack before sending the next. The board drops a held picture when no action has come for 1.5 s (the page gone); the page sends a still picture again every 0.5 s. The bridge and the
browser (Web Serial) both check tokens against this grammar before writing. Holding the knob for 2 s
steps the standalone magnet mode (off, north, south) with no computer attached.
