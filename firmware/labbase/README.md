# labbase firmware

The firmware of the Hands-on Lab's Big Kit (14-port board), copied unchanged from the Hands-on Lab.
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

With the Atech SDK installed (`bridge/requirements.txt`) and the bridge stopped:

```powershell
atech validate firmware\labbase
atech build firmware\labbase      # compiles only
atech upload firmware\labbase     # flashes the board on USB
```

## What it sends (30 Hz, NDJSON)

Key `"s"`: `[dist_mm, ax, ay, az (g), gx, gy, gz (deg/s), knob, down_mask, presses1, presses2, pressesKnob, magnet_mode, millis]`.
`down_mask` bit 0 = button 1, bit 1 = button 2, bit 2 = knob push. `dist_mm` is 32767 when nothing is in range.
`millis` is the board clock (unsigned 32 bit).

Key `"z"`, only while the depth picture is on (`z1`): 64 zone distances in mm, `row * 8 + col`, 0 = no reading.

## What it accepts

One action, `{"action":"fx","value":"<tokens>"}`, tokens separated by `;`:

| Token | Meaning |
|---|---|
| `z0` / `z1` | depth picture off (4x4, 30 Hz) / on (8x8, 15 Hz) |
| `p<54 hex>` | 3x3 light grid, 9 pixels of `RRGGBB` |
| `m<-255..255>` | motor speed |
| `t<hz>,<ms>` | tone; `t0,0` stops |
| `v<0..1>` | speaker volume |
| `r<RRGGBB>` | knob ring colour |
| `b1<RRGGBB>` / `b2<RRGGBB>` | button lights |
| `d<RRGGBB><LL>\|<title>\|<big>\|<note>` | small screen: vessel colour, level `00`..`99`, texts of at most 20, 10 and 20 characters (printable ASCII without `; \| " \`) |

The board acknowledges each action; wait for the ack before sending the next. The bridge and the
browser (Web Serial) both check tokens against this grammar before writing. Holding the knob for 2 s
steps the standalone magnet mode (off, north, south) with no computer attached.
