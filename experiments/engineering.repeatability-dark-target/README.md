# Does a dark target change the sensor's readings?

`engineering.repeatability-dark-target` · guided · fork of `engineering.repeatability-vs-distance` 0.2.0

A teacher variant made by changing only content fields of the parent: the target is a matt black card, and the
question, prediction and one misconception are about reflectance. Protocol, analysis graph, distances and
repeats are unchanged, so results can be compared directly with a white-card run on the same station.

## What changed from the parent

| Field | Parent | This variant |
|---|---|---|
| `apparatus.objects` | matt white card | matt black card, plus the white-card results |
| `learning.question` | spread and error vs distance | effect of a dark target on spread, error and dropouts |
| `learner.prediction` | spread at 100 vs 600 mm | black vs white spread at 600 mm |
| `provenance.parent` | none | `engineering.repeatability-vs-distance` 0.2.0 |

## What to expect, honestly

Dark surfaces return less of the sensor's 940 nm light, so more spread and more 32767 dropouts at long range
are likely, but "black" to the eye is not necessarily dark in the infrared. ST's datasheet (DS13754 Rev 13,
Table 20) gives a typical 800 mm (minimum 600 mm) range for a 17 % grey target filling the view in 5 klx
ambient light at 8x8; a black card may reflect less than that, so expect "no target" readings at 600 mm. The class's own comparison is the
result. Some black papers look grey to the sensor.

## What it needs from the hardware

Same as the parent: `tof.min_distance` at 1 Hz or more (the standard firmware measured 2.00 Hz, about 60
readings per 30 s trial). No fixtures of its own; the parent's synthetic fixtures can be used for rehearsal.

## Validation state

`draft`. Not yet run on hardware.
