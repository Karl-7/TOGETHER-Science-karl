# The 64-pixel lab: what can a depth sensor see?

`optics.sixty-four-pixels` · family optics-sensing · inquiry · about 40 min (estimated) · ages 13-19

The VL53L5CX divides its roughly 45° × 45° view into 8 × 8 zones and reports one distance per zone from the
travel time of its own 940 nm infrared light. Three short tasks:

1. **Wall and ruler.** The sensor faces a wall square-on at a ruler-measured distance. The median of zone
   (row 3, col 3) over 10 s is compared with the ruler.
2. **Occlusion.** A near box covers part of the view in front of the wall. Zones split into "box" and "wall";
   no zone reports both. `grid_min` shows what a single-number sensor would report: only the box.
3. **Blind spots.** A dark cloth, an angled mirror and an open doorway produce invalid zones, which are shown
   blank and kept as `null`. They are never filled in, interpolated or counted as zero.

## Analysis

| Node | Operator | Output |
|---|---|---|
| `centre_zone` | `grid_select_zone` (row 3, col 3) | one zone over time; invalid readings become flagged gaps |
| `centre_summary` | `robust_summary` | median, MAD, n for comparison with the ruler |
| `nearest` | `grid_min` | nearest valid zone, as `tof.min_distance` would report |
| `points` | `grid_to_points` (45° FOV, sensor frame) | each zone as a point along its viewing direction |

An 8 × 8 grid has no exact "centre zone"; (3, 3) is one of the four central zones. Pick whichever sits on the
wall's flat area.

## Honest limits

- Accuracy is not documented by the SDK; depends on surface reflectance, size and ambient light. The ruler
  comparison in task 1 is how a class finds out for its own station.
- Whether each zone reports the radial distance or a distance along the sensor axis affects the corner zones
  (about 1/cos(27°) ≈ 12% longer at the corner zones if radial). Task 1's second question lets students find out
  instead of being told.
- Zone orientation relative to the case is not documented: the set-up check with a hand settles it.
- A zone partly covering box and wall may report either surface or a low-confidence value.

## What it needs from the hardware

- `tof.zones` from the zone-streaming firmware profile. **Not yet received on this station**: documented 15 Hz
  at 8 × 8, rate unconfirmed. This package cannot run until zones arrive. Static scenes, so ≥ 1 Hz is enough.
- No calibration; the ruler is the reference.

## Fixtures

None yet. A zone fixture should be recorded from the real firmware once zones stream, so that the packet
format is not guessed.

## Validation state

`draft`. Needs `tof.zones` on hardware.
