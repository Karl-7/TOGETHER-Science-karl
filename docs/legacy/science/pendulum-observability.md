# Pendulum: can the sensor see it swing?

This page works out, from geometry and the sensor's published field of view, whether the distance sensor can
observe the pendulum experiments (`mechanics.pendulum-period` and the experiments built on it), and how to
place it. It is a calculation, not a measurement. No pendulum has been recorded with the instrument yet, and
every number below is derived from the stated geometry and the sensor's datasheet.

## What the sensor sees

The VL53L5CX looks at a square cone 45° wide and 45° high (65° diagonal; ST datasheet DS13754 Rev 13,
Table 2). The standard firmware reports the nearest valid distance across all 64 zones once every 500 ms
(2.00 Hz, measured; see `evidence/conformance/2026-12-05-stock-captures-analysis.md`). The streaming firmware
(`firmware/stream-tof`) reports every frame at the sensor's documented 15 Hz at 8x8 and adds a frame counter
and a device time stamp. The 15 Hz figure is documented, not yet measured on this board.

## The case worked here

| Quantity | Value |
|---|---|
| Pendulum length L | 0.40 m |
| Period T = 2π√(L/g) | 1.268 s |
| Bob diameter | 30 mm |
| Amplitude A (small swing) | 75 mm each side of the midpoint |
| Peak speed at the midpoint (Aω) | 372 mm/s |
| Sensor to bob, across the swing | 80 mm |
| Half-width of the view at 80 mm (80 mm × tan 22.5°) | 33 mm |

The sensor sits beside the lowest point of the swing and looks across it, so the bob crosses the field of view
twice per period, once in each direction.

## Where the bob is detected

Three definitions, from strict to generous. Each is a window around the midpoint, where x is the bob centre's
distance from the midpoint.

| Bob counts as detected when | Window | Time in the zone per pass | Time out of view between passes |
|---|---|---|---|
| it is completely inside the view | \|x\| < 18 mm | 0.098 s | 0.536 s |
| its centre is inside the view | \|x\| < 33 mm | 0.184 s | 0.354 s |
| any part of it is inside the view | \|x\| < 48 mm | 0.280 s | 0.354 s |

The pass train, two passes per period, arrives at 2 / 1.268 s = 1.58 Hz.

## At the 2 Hz standard rate

- A reading falls inside a pass with probability dwell / 0.5 s, which is 0.20 (completely in), 0.37 (centre
  in) or 0.56 (any part in). Most passes produce no reading at all, and which ones are caught depends on how
  the swing happens to line up with the 500 ms clock.
- The pass train is at 1.58 Hz. A 2 Hz sampler has a Nyquist limit of 1 Hz, so the passes are above it. Even
  the passes that are caught cannot be read as a regular train.
- Result: **midpoint passes are not observable at the standard rate.** This is a property of the rate, not of
  the sensor. The pendulum manifest keeps `minRateHz: 8` for this reason, so the compiler already refuses to
  call this experiment ready on the standard firmware.

## At a 15 Hz custom configuration

The frame interval is 66.7 ms.

- Samples per pass: about 1.5 (completely in), 2.8 (centre in) and 4.2 (any part in). Every pass is caught.
- Timing of one crossing: a threshold crossing is known to within one frame, a uniform uncertainty of
  66.7 / √12 ≈ 19 ms. A period measured between two crossings of the same kind has an uncertainty near
  27 ms (19 × √2) for one cycle.
- Averaged over about 15 cycles the standard error of the period falls to roughly 7 ms, about 0.6 % of 1.268 s.
  That is enough to separate lengths a few centimetres apart, which is what the period-versus-length
  experiments need. It assumes the 15 Hz rate holds and the frame counter shows no skipped frames.
- Blur: at the midpoint the bob moves 372 mm/s × 66.7 ms ≈ 25 mm per frame, close to the width of the
  bob. A single frame therefore shows a smeared bob, and the crossing time is the only reliable output.
  Distance values during the pass are not a trajectory.
- Result: **midpoint passes are observable at 15 Hz** as timing events, with the uncertainty above.

## Recommended placement

1. Use the streaming firmware at 15 Hz, with its frame counter and device time stamp, so a missed frame is
   visible rather than silent.
2. Place the sensor 80 to 100 mm from the bob's path, beside the midpoint, looking across the swing, with its
   window level with the bob. The view is then 66 to 83 mm wide, wider than the bob and narrow enough that
   the bob leaves it between passes.
3. Make the bob easy to detect. A broad, flat, matt face turned toward the sensor, or a small matt card
   attached to the bob as a flag, gives a strong return across several zones. Keep everything else in the
   view farther away than the swing, so that the nearest-thing rule picks the bob and nothing else.
4. State the detection rule in the record (completely in, centre in or any part in) and use the same rule for
   every trial. The three rules shift all crossing times consistently, so the period is unaffected, but
   mixing rules inside one measurement is not allowed.

## A broader target, or a different observable

- **Broad target.** The calculation above is limited by how long the bob stays in view. A flag several
  centimetres wide, with the sensor farther back, lengthens the dwell and gives more samples per pass at a
  given rate. The cost is a bigger moving mass and a changed pendulum, which must be recorded.
- **Along the swing.** Placing the sensor in line with the swing (looking along the direction of motion) turns
  the pendulum into a continuous distance signal, and the period comes from its zero crossings. That does
  not need the bob to pass through a narrow view. At the 2 Hz standard rate it is only a hypothesis for
  lengths of 1 m or more, which give about four readings per period, and the timing spread of the host
  receive path (a standard deviation of 41 to 84 ms in the recorded sessions) counts against it. It becomes
  practical at 15 Hz. It is not tested.

## What is measured and what is not

| Statement | Class |
|---|---|
| 2.00 Hz standard rate | measured |
| 45° × 45° field of view, 15 Hz maximum at 8x8 | documented by the manufacturer |
| Dwell times, samples per pass, timing uncertainty, blur per frame | derived from the geometry above |
| A pendulum observed through either placement | not measured |

Until a pendulum has been recorded with this instrument, the pendulum experiments stay in draft and run on
rehearsal data only.
