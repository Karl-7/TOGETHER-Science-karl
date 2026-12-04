# How repeatable is the sensor at different distances?

`engineering.repeatability-vs-distance` · guided · about 45 min (estimated) · ages 14-19

A card is held still at six ruler-marked distances (100, 200, 300, 500, 700, 1000 mm), three 10 s trials each.
Each trial is summarised robustly; the trial medians are then fitted against the ruler distance.

## Analysis

| Node | Operator | Output |
|---|---|---|
| `quality` | `quality_classify` (sentinel 32767, range 0-4000 mm) | flags "no target", gaps, stuck values; values unchanged |
| `summary` | `robust_summary` | per trial: n, median, MAD, mean, sd, min, max |
| `by_distance` | `trial_aggregate` by `true_distance` | mean of 3 trial medians, sd, standard error |
| `calibration_line` | `linear_fit` | reading = slope × ruler + intercept, both with standard errors |

- **Repeatability** = MAD (or sd) within a trial, and spread of the three trial medians.
- **Accuracy** = median − ruler at each distance; summarised by intercept (offset, mm) and slope (scale).
- `missingData: flag-and-exclude`: 32767 readings are counted and reported, then left out of the summaries.
  They are never replaced.

## Reference measurement and its limits

Tape measure with its zero at the sensor window. Reading uncertainty about ±1 mm; the larger risk is a zero
misplaced at the board's edge or the card not square to the sensor, which adds a constant offset of several
millimetres. That offset is indistinguishable from a sensor offset unless the zero is checked from the side.
See `docs/science/reference-protocols.md`.

## Teacher-authorable variant

The manifest is meant to be forked in Studio. The fields a teacher usually changes: the distances in
`acquisition.trials.conditions`, the target (`apparatus.objects`) and the question. An example fork is
`engineering.repeatability-dark-target`, which changes only the target to a matt black card and asks how
reflectance changes spread and dropouts. Its `provenance.parent` points back here.

## What it needs from the hardware

- `tof.min_distance` at ≥ 2 Hz (current firmware about 9.5 Hz). Timing precision does not matter here.
- Note from the module descriptor: the current tester firmware takes the minimum over all zones including
  low-confidence ones, which may add outliers at long range; the robust summary is chosen for this reason.

## Fixtures

`fixtures/synthetic-static-100mm|300mm|600mm|1000mm.ndjson`: **synthetic** rehearsal data with a built-in
+6 mm offset, noise of 1.5 mm + 0.6% of range and 3% dropouts. The 600 mm file is not a protocol distance; it
exists to test that the analysis does not assume the preset list. Not measurements.

## Validation state

`draft`. Not yet run on hardware.
