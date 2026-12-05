# Reference measurements: how to make them, and how good they are

Every sensor result in the catalogue is checked against a measurement made with a different, simpler
instrument. The reference measurement is entered by hand as a `manual` variable with its instrument and
resolution. This page says how to make each one and how good it is in practice, so that "agrees with the
reference" means something. The limits below are typical classroom values, not certified ones; where a class
can measure its own limit (e.g. two people reading the same ruler), that is better.

Resolution is the smallest step you can read. Uncertainty is how far from the true value the reading may
reasonably be. For hand measurements the uncertainty is almost always larger than the resolution.

## Ruler and tape measure (length)

Used for: pendulum length L, distance marks, sensor-to-target distances, ramp rise and length.

**How.**

1. Use a steel rule or a tape with 1 mm divisions. Check the tape's end hook is not bent or loose; a loose hook
   can shift every reading by 1-2 mm.
2. Put the zero exactly at the reference point (for the distance sensor: the front face of the sensor window,
   not the edge of the board). Check from the side, eye level with the scale.
3. Read with your eye straight in front of the mark (parallax at 45° can add about 1 mm with a thick rule).
4. Two people read independently. If they differ by more than 2 mm, measure again.
5. Record in the unit the package asks for, to the resolution stated (L in metres with three decimals, e.g.
   0.400 m; distances in mm).

**Honest limits.**

| Situation | Typical uncertainty |
|---|---|
| Straight length along a rigid rule, both ends visible | ±1 mm |
| Pendulum L, pivot to centre of bob | ±2-3 mm (finding the pivot point and the bob's centre is the hard part) |
| Sensor window to target on a table, 100-1000 mm | ±1-2 mm reading, plus any error in placing the zero |
| Tape over 1 m that sags or is not straight | several mm, always making the reading too long |

**The most common systematic error** is a misplaced zero or a wrong reference point: measuring the pendulum to
the top of the bob instead of its centre (a 30 mm bob gives 15 mm too short), or the sensor distance from the
board edge instead of the window. These shift every reading the same way and do not show up as spread.

## Stopwatch (time)

Used for: 10 periods of the pendulum, elapsed time between distance marks.

**How.**

1. Use a stopwatch or phone timer that shows hundredths of a second.
2. Watch a fixed reference point (for the pendulum: the lowest point, marked on tape), not the turning points,
   because the bob moves fastest there and the moment of passing is sharpest.
3. Start on a pass, counting "zero". Count each pass **in the same direction** as one. Stop on "ten".
   Starting with "one" is the classic error and gives nine periods instead of ten.
4. Divide by the number of periods. Repeat at least twice; if two timings of ten periods differ by more than
   0.3 s, time again.

**Honest limits.** Human reaction time at start and stop is about 0.1-0.2 s each, but much of it cancels when
the same person anticipates both events. A practical uncertainty for one timing is ±0.1-0.2 s in total. Timing
N periods divides that by N:

| Timed | Uncertainty in the total | Uncertainty per period |
|---|---|---|
| 1 period | ±0.15 s | ±0.15 s (about 10% at T = 1.4 s) |
| 10 periods | ±0.15 s | ±0.015 s (about 1%) |
| 20 periods | ±0.15 s | ±0.008 s (about 0.5%), but amplitude decays and counting errors become more likely |

The display's 0.01 s resolution is not the uncertainty. Miscounting by one period is a much larger error than
reaction time and is checked by repeating.

## Distance marks plus stopwatch (speed)

Used for: `kinematics.constant-speed`.

**How.**

1. Draw marks every 100 mm with the ruler on paper taped down in a straight line; measure each mark from the
   sensor window, not from the previous mark (errors then do not add up).
2. One person moves the target, one times. Start the stopwatch as the front of the target crosses the first
   mark and stop it at the last mark. Record which marks.
3. Reference speed = distance between the two marks / elapsed time.

**Honest limits.** Marks to about ±1 mm each, so ±2 mm over 500 mm (0.4%). Judging when the target "crosses" a
mark adds a few millimetres. Timing over about 10 s is good to ±0.15 s (1.5%). Overall the reference speed is
good to about 2-3%, and it is an **average** over the whole run: it cannot show whether the speed was constant.

## Room thermometer (air temperature)

Used for: `thermal.sensor-cooling` (draft).

A liquid-in-glass or digital room thermometer read to 0.1-0.5 °C. Place it at the same height as the board,
out of sunlight and away from people, and let it settle for 5 minutes. Typical uncertainty ±0.5 °C unless it
has been checked against a reference, for example ice water (0 °C).

## Outdoor-air check (CO₂)

Used for: `environment.classroom-co2` (draft).

There is no practical independent CO₂ reference in a classroom. Outdoor air, away from traffic and people, is
about 420-450 ppm. Reading the sensor outdoors (or at a wide-open window) for 5 minutes checks only for a gross
offset. It is a sanity check, not a calibration.

## What "agreement" means

A sensor result agrees with its reference when the difference is no larger than the combined uncertainty,
roughly √(u_sensor² + u_reference²). Report the difference with its sign and in percent, and state which
reference was used. Do not adjust readings to make them agree.
