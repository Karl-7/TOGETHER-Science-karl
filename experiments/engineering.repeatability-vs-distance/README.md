# How repeatable is the sensor at different distances?

`engineering.repeatability-vs-distance` · guided · about 50 min (estimated) · ages 14-19

A matt white card stands still at five ruler-measured distances (100, 200, 300, 450, 600 mm). At each distance
the class records three 30 s trials, moving the card away and back between trials. Every trial gives a bias
(mean reading minus ruler distance) and a repeatability (standard deviation of the readings).

## Why these distances and this setup

- **The sensor reports the nearest thing in a wide view.** The VL53L5CX looks at a square cone 45° wide and
  45° high (65° diagonal; ST datasheet DS13754 Rev 13, Table 2), and the standard firmware sends the smallest
  distance across all 64 zones. A table surface in the lower part of that view would beat the card. With the
  sensor window 25 cm above the table, the lowest edge of the view reaches the table only beyond
  0.25 m / tan 22.5° ≈ 600 mm, so 600 mm is the furthest mark. The no-card check in the setup confirms this
  on the actual bench rather than trusting the geometry.
- **Well inside the sensor's range.** ST specifies ranging from 2 cm per zone and, for a white target filling
  the view in 5 klx ambient light at 8x8 and 15 Hz, typically 1100 mm (minimum 950 mm; Table 20). 100-600 mm
  keeps an A4 card comfortably within that, even near a bright window.
- **Even steps.** Five distances give a trend that a straight line can test with three degrees of freedom.

## Samples, trials and rate

- The standard firmware sends one reading every 500 ms. Two recorded sessions measured **2.00 Hz**
  (evidence/conformance/2026-12-05-stock-captures-analysis.md). A 30 s trial therefore gives about
  **60 readings**; a 10 s trial would give only about 20.
- The experiment asks for at least 1 Hz, so the measured rate (95 % interval 1.99-2.01 Hz) clears it with
  margin. Timing precision does not matter for a still card.
- The sensor ranges internally at 15 Hz and the firmware reports every 500 ms, so consecutive readings come
  from different ranging frames. The standard firmware sends no frame counter, so this is documented by the
  SDK, not checked per reading.
- 5 distances × 3 trials = 15 trials, about 900 readings and 7.5 minutes of recording.

## Analysis (vetted operators only)

| Node | Operator | Output |
|---|---|---|
| `quality` | `quality_classify` (sentinel 32767, range 0-4000 mm) | flags "no target", gaps, stuck values; values unchanged |
| `error` | `residual` (reading minus `true_distance`) | one error per valid reading |
| `error_summary` | `robust_summary` | per trial: n, mean, sd, median, MAD, min, max |
| `trial_bias` | `summary_stat` (mean) | bias of the trial with standard error sd/√n |
| `trial_sd` | `summary_stat` (sd) | repeatability of the trial |
| `trial_n` | `summary_stat` (n) | valid readings in the trial |
| `bias_by_distance` | `trial_aggregate` by `true_distance` | mean bias, sd between trials, n trials, standard error |
| `repeatability_by_distance` | `trial_aggregate` by `true_distance` | mean within-trial sd |
| `readings_by_distance` | `trial_aggregate` by `true_distance` | valid readings per trial |
| `bias_trend` | `linear_fit` | bias = intercept + slope × distance (constant offset and scale error) |

**Definitions.** Bias = mean of valid readings − ruler distance. Repeatability = sample standard deviation
(n − 1) of valid readings in one trial. The spread of the three trial biases at one distance shows how well
the whole measurement, card placement included, reproduces.

**Invalid readings.** 32767 means nothing was in range. Those readings are counted, flagged and left out of
every summary (`missingData: flag-and-exclude`). They are never replaced or interpolated. A trial where more
than one reading in ten is "no target" should be noted and repeated; the count is itself a result.

## Uncertainty

- Of one trial's bias: the standard error sd/√n from the readings.
- Of the bias at one distance: the standard error of the three trial biases (sd/√3), which also contains the
  card placement. Combine it with the ruler uncertainty: about 0.5 mm for reading a millimetre scale and
  1-2 mm for placing the zero below the window and setting the card square. A careful setup gives a ruler
  uncertainty near 1 mm; state the value used.
- Report bias to the nearest millimetre and standard deviations to 0.5 mm. The sensor reports whole
  millimetres.

## Reference measurement and its limits

Tape measure with its zero directly below the sensor window. The largest risk is a zero placed at the board
edge or a card that is not square, which adds a constant offset indistinguishable from sensor bias. ST's own
accuracy figures (±15 mm for 20-200 mm; ±5 % to ±11 % beyond 200 mm depending on target and light; 2.7σ, a
target filling the whole view, no cover glass; Table 21) describe the bare chip under laboratory conditions.
They are a capability reference, not a prediction for this card and module. See
`docs/science/reference-protocols.md`.

## What to write down for each trial

Ruler distance, card (colour, finish, size), card orientation (square to the sensor), what is behind the card,
room lighting (lights on, daylight, near a window), date and time. The run record keeps the timestamps,
the measured sample rate and the invalid count.

## Teacher-authorable variant

The fields a teacher usually changes in Studio: the distances in `acquisition.trials.conditions`, the target in
`apparatus.objects`, and the question. `engineering.repeatability-dark-target` changes only the target to a
matt black card. `engineering.target-angle` keeps the kit and turns the card instead.

## Fixtures

`fixtures/synthetic-static-<100|300|600>mm-trial<1-3>.ndjson`: **synthetic** rehearsal data at the standard
firmware's 2 Hz cadence, 30 s per trial, with a +6 mm sensor offset, a small placement error per trial, noise
of 1.5 mm + 0.6 % of range and 3 % "no target" readings. Generated by
`fixtures/synthetic/generate-static-target.mjs`. Not measurements. `packages/conformance/src/experiments.test.ts`
runs the full analysis on them and checks it recovers the built-in bias.

## Validation state

`draft`. Not yet run on hardware. Rehearsal fixtures only.
