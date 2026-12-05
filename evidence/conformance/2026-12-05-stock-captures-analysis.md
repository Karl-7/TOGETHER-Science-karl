# Distance sensor captures of 2026-12-04: rate, jitter, gaps and artefacts

Two real captures from the same board (Atech 10-port Medium, ESP32-S3) with the distance sensor module
(VL53L5CX) in port 4, recorded on 2026-12-04 with host receive times. Re-analysed on 2026-12-05 with two
independent tools: the conformance suite (`packages/conformance`) and a stand-alone cross-check written
without it (`scripts/conformance-crosscheck.mjs`).

| File | Rows | What the board was sending |
|---|---|---|
| `fixtures/recorded/2026-12-04-distance-min-static.ndjson` | 189 | the module's built-in min-distance event only |
| `fixtures/recorded/2026-12-04-distance-min-devboard-15s.ndjson` | 469 | the same built-in event (30 rows) plus a project loop re-sending the min distance every ~34 ms (439 rows, payload marked `fast`) |

The SDK documents the built-in event as "Emitted every 500 ms", with the sensor ranging at 15 Hz in a
background task whose cached value the getters return (`registry/raw/info-distance_sensor.json`, atech
1.0.0a16).

## Commands (run from the repository root)

```
npm run conformance -- --descriptor registry/modules/distance_sensor.json --capture fixtures/recorded/2026-12-04-distance-min-static.ndjson
npm run conformance -- --descriptor registry/modules/distance_sensor.json --capture fixtures/recorded/2026-12-04-distance-min-devboard-15s.ndjson
node scripts/conformance-crosscheck.mjs fixtures/recorded/2026-12-04-distance-min-static.ndjson fixtures/recorded/2026-12-04-distance-min-devboard-15s.ndjson
```

Saved reports (same commands with `--label`, `--origin` and `--out`):
`2026-12-05-distance-min-static.json`, `2026-12-05-distance-min-devboard-15s.json`,
`2026-12-05-stock-captures-crosscheck.json` (this folder). Both conformance runs: verdict WARN, 0 fail.

## Results: the built-in 500 ms event

| | Static capture | Built-in stream inside the devboard capture |
|---|---|---|
| Timed readings | 39 (after a 150-row history block) | 30 |
| Span | 18.959 s | 14.521 s |
| Rate, least squares (cross-check) | **2.0009 Hz**, 95 % CI 1.9915-2.0103 | **2.0011 Hz**, 95 % CI 1.9961-2.0061 |
| Period | 499.8 ± 1.2 ms | 499.7 ± 0.6 ms |
| Rate, (n-1)/span (conformance suite) | 2.0043 Hz, 95 % CI 1.9953-2.0134 | 1.997 Hz |
| Interval p5 / p50 / p95 | 265 / 520 / 547 ms | 432 / 505 / 561 ms |
| Interval sd (host jitter) | 84 ms | 41 ms |
| Gaps (interval > 1.5 × median) | 0 | 0 |
| Sequence | 83-271 contiguous, nothing lost | 43589-44057 contiguous, nothing lost |
| Exact duplicate lines | 0 | 0 |
| Out-of-range sentinel 32767 | 0 | 0 |
| Values (timed) | 3-4 mm, median 4 | 1-2 mm, median 1 |

**Conclusion: the 2 Hz rate of the standard built-in event is confirmed** by two independent captures and two
independent estimators, and matches the documented 500 ms period. The descriptor's `rateHz: 2.0` stands.

## The correction from ~9.5 Hz, kept on record

Earlier notes gave about 9.5 Hz (9.638 Hz in `evidence/hardware/2026-12-04-feed-rate.json`) for the static
file. That figure divides all 189 rows by the span, but the first 150 rows (sequence 83-232) all carry one host
time, 0.021 s: they are the feed's buffered history delivered in one block when recording started, not
readings taken at that moment. Excluding them leaves 39 timed readings at 2.00 Hz. The 9.6 Hz figure was an
artefact of buffered history and is not a rate. The earlier reports `2026-12-04-*.json` remain unchanged as
the record of that first pass (they compared against a descriptor that still said 9.6 Hz at the time).

## Artefacts and what they mean

- **History block.** 150 leading rows with one timestamp in the static file. The conformance suite drops them
  from timing by default and says so (`WARN History block`). Their values (1-761 mm) are real readings of an
  earlier moment with unknown times; they are not used for rate or statistics.
- **Host-path jitter, not sensor jitter.** In the static file, intervals cluster at 505-555 ms with four short
  intervals of 251-268 ms (one roughly every ten readings). This is what arrival times look like when the
  recorder fetches in bursts on a ~260 ms cycle: each 500 ms event usually waits for the second fetch and
  occasionally for the first. The mean period is unaffected (499.8 ms). Rate, jitter and gaps in these files
  describe the path from board to recorder; the standard event carries no device timestamp to separate the
  two.
- **Shared timestamps.** The devboard file has 139 rows that share a host time with the previous row (the
  `fast` stream arrives in batches). These are batched deliveries, not duplicates: every row has its own
  sequence number.
- **Serial update rate is not measurement rate.** The devboard file totals 31.4 Hz on one key, but it is two
  streams: the built-in 2.0 Hz event and a project loop at 29.4 Hz (period 33.96 ms). The loop re-reads a
  cached value from a ranging task documented at 15 Hz, so at most about half of the `fast` rows can carry a
  new measurement, and without a device frame counter none of them can be proven independent. The 29.4 Hz
  and 31.4 Hz figures are serial update rates. They must not be used as the sensor's measurement rate.
- **Repeated values.** 385 consecutive identical values (1 mm) in the `fast` stream and runs up to 13 in the
  static stream. The window was covered in both files, so a constant value is expected; these files cannot
  separate a still target from a stale value.
- **Sentinel 32767.** Zero occurrences in both files: the out-of-range path is not exercised by these real
  captures. It is covered by software tests only.
- **No distance information.** Values of 1-4 mm mean the window was covered or touched. These captures
  measure timing, not distance, bias or repeatability.

## What this means for the experiments

- `engineering.repeatability-vs-distance` and its fork now require 1 Hz. The measured lower confidence bound
  (1.9953 Hz, conformance estimator) sits just under 2 Hz, so a 2 Hz requirement would refuse the standard
  firmware on measured evidence. 30 s trials give about 60 readings at the measured rate.
- `mechanics.pendulum-period`, `kinematics.constant-speed`, `computing.sampling-and-aliasing` and
  `mechanics.hidden-length` stay rehearsal-only on the standard firmware (they need 5-8 Hz).
- No physical repeatability, bias or pendulum result exists yet. The first one needs the procedure in the
  experiment's README run on the bench.
