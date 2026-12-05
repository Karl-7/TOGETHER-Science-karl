# How does length set a pendulum's period?

`mechanics.pendulum-period` · guided · about 50 min (estimated) · ages 13-19

Students hang a small bob on a thread, let it swing past a VL53L5CX distance sensor, and get the period from
the moments the bob passes through the sensor's view. They repeat at three lengths, time ten swings with a
stopwatch as an independent check, and compare both with the small-angle model `T = 2π·√(L/g)`.

## What the sensor actually sees

The sensor does not track the bob's position along its arc. It reports the distance to the nearest object in
its 45° field of view (`tof.min_distance`). Set up as described, that is:

- the **bob** (about 65 mm away) while any part of it is in view, near the bottom of the swing;
- the **backstop** (300-400 mm away) near the two turning points, where the bob is out of view.

Nothing else may be inside the 45° cone: the sensor is raised at least 200 mm above the table so the
table surface is farther away than the backstop.

So the range signal is a train of dips. Each dip is one **pass** of the bob through the lowest region.

**Two passes make one period.** In one full period the bob crosses the bottom once going one way and once
coming back. The analysis therefore takes the times at which the range falls through 200 mm (the bob entering
the view), and measures the period from every **second** event:

```
T_j = t(2j+2) - t(2j)          j = 0, 1, 2, ...  (non-overlapping full cycles)
T   = mean(T_j),  u(T) = sd(T_j) / sqrt(number of cycles)
```

At least 5 full cycles (11 entry events) are required, otherwise `period_estimate` refuses. A 20 s trial
gives about 15 cycles at L = 0.40 m and 11 at L = 0.80 m.

Why every second event and not every event: if the sensor is a few millimetres off the lowest point, or the
bob enters from the left and from the right at different edges of the view, consecutive intervals alternate
between a short and a long value. Their sum is always one full period, so pairing events removes the offset.
The synthetic rehearsal files include a 4 mm offset so this alternation is visible.

If a pass is missed, one cycle comes out about 1.5× too long and the operator warns that a cycle differs from
the median by more than 25%. Re-run that trial rather than editing the events.

## Model and assumptions

`T = 2π·√(L/g)` with `g = 9.82 m/s²` (a constant symbol, local value for Sweden to 3 significant figures).

| Assumption | How the protocol keeps it true | Size of the effect if broken |
|---|---|---|
| Small amplitude | Release 75 mm from rest at every length (≤ 11° at L = 0.40 m) | Period longer by ≈ θ0²/16: 0.2% at 11°, 0.4% at 15°, 1.7% at 30° |
| Rigid, fixed pivot | Clamp the thread; check the clamp does not move | A flexing support lengthens T unpredictably |
| Point mass, light thread | 30 mm dense bob, thin thread | ≈ +r²/(5L²) relative: < 0.03% here |
| L to centre of mass | Ruler from pivot to bob centre | ΔT/T = ½ ΔL/L: 1 cm at 0.40 m → 1.2% |
| Negligible damping | Dense bob, 20 s trials | Amplitude drops slowly; period barely changes |

## Independent references

- **Length:** metre ruler, 1 mm divisions, read by two people (see `docs/science/reference-protocols.md`).
- **Period:** stopwatch time for 10 periods, `t10_stopwatch`. Dividing by 10 spreads the human reaction error
  (typically 0.1-0.2 s per start/stop) over ten periods, giving about ±0.02 s per period.

## Analysis graph

| Node | Operator | Output |
|---|---|---|
| `passes` | `threshold_events` (level 200 mm, falling, hysteresis 20 mm) | entry times of the bob, s |
| `period` | `period_estimate` (falling, 2 events per cycle, ≥ 5 cycles) | T ± standard error, s |
| `model_period` | `model_eval` of `small_angle` at the trial's L | predicted T, s |
| `residual` | `residual` | measured − model, s |
| `by_length` | `trial_aggregate` grouped by L | mean and spread of 3 repeats |
| `power_law` | `power_fit` of T against L | exponent b (model: 0.5) |

The 200 mm level assumes the geometry above. If your backstop is at a different distance, set the level about
halfway between the bob reading and the backstop reading.

## What it needs from the hardware

- `tof.min_distance` at **≥ 8 Hz**. The standard firmware sends 2 Hz (measured; an earlier ~9.5 Hz figure
  counted a buffered history block), so this lesson needs the zone-streaming firmware profile (15 Hz at 8x8
  documented, not yet measured) and stays rehearsal-only until then. Whether 8 Hz is enough depends on when a
  partly visible bob registers: see `docs/science/pendulum-observability.md`.
- **Per-sample timing.** The period comes from event times, so each sample needs a time that is good to a few
  milliseconds. The live host feed currently delivers samples in batches about 0.5 s apart (visible in
  `fixtures/recorded/2026-12-04-distance-min-static.ndjson`); host receive times alone would make the period
  meaningless. A device timestamp (the zone-streaming firmware profile adds `t_ms`, device millis at capture,
  to every distance event), or times reconstructed from the sequence number at a verified rate, is required.
  **Status: pending hardware test.**
- The tester firmware's minimum includes low-confidence zones; a spurious short reading between passes would
  look like an extra pass. The streaming profile uses only confident zones.
- No calibration: the period depends only on timing, not on the absolute distance.

## Fixtures

`fixtures/synthetic-pendulum-L0.40|0.50|0.60|0.80.ndjson` are **synthetic** rehearsal files (source
`synthetic-fixture`), generated by `scripts/fixtures/generate-synthetic.mjs`. Each file's first line states the
model and the true period, e.g. 1.4198 s for L = 0.50 m (1.4178 s small-angle plus the amplitude correction).
They use idealised even timing. They are not measurements.

Rehearsal check on these synthetic files with a plain re-implementation of the two analysis steps (entry
events at 200 mm, every second event): recovered periods were within 0.4% of the generated values
(e.g. L = 0.40 m: 1.2701 s against 1.2709 s; L = 0.80 m: 1.7895 s against 1.7944 s). This shows the method
and settings fit the geometry; it says nothing about a real pendulum.

## Validation state

`draft`. Not yet run on hardware. No results are claimed.
