# Teacher guide: How does length set a pendulum's period?

## In one paragraph

Groups of 3-5 measure the period of a simple pendulum at three lengths (0.40, 0.60 and 0.80 m), three trials
each. The distance sensor sees the bob each time it passes the lowest point; the software turns those passes
into a period with an uncertainty. A stopwatch timing of ten swings gives an independent check. Students then
compare both with `T = 2π·√(L/g)` and, as an extension, fit `T = a·L^b` to find b.

## Before the lesson (10 min per station)

1. Clamp the thread firmly at the pivot. A loop over a rod that can slide or roll will spoil the period.
2. Raise the sensor on books to bob height, at least 200 mm above the table, facing across the swing plane,
   about 80 mm from the bob at rest. Its view is a 45° cone and it reports the nearest thing anywhere in it,
   so the table edge, the stand and hands must stay out of that cone.
3. Put a book or board 300-400 mm behind the bob. Without it the sensor reads "no target" (32767) between
   passes, which the software treats as missing data.
4. Swing the bob once with Record off and watch the live graph: the range should dip to about 65 mm near the
   bottom of each swing and return to the backstop reading near each end. Two dips per full swing.

## Timing

| Phase | Minutes |
|---|---|
| Prediction (4× longer string: what happens to T?) | 5 |
| Set-up check and first length | 10 |
| Remaining lengths, 3 repeats each, stopwatch timings | 20 |
| Compare with model, discuss residuals | 10 |
| Extension: power fit | 5 |

## The physics to draw out

- **Two dips per period.** This is the most common reading error. Ask students to watch the bob and the graph
  together and count dips for one full there-and-back swing.
- **Square root.** Four times the length gives twice the period. Doubling the length gives √2 ≈ 1.41×.
- **Mass does not appear.** If time allows, swap the bob for a lighter one of similar size at the same L.
- **Amplitude.** For small swings T barely depends on amplitude (0.2% at 11°). A deliberate 30° release gives
  about 1.7% longer, which is just about detectable here; that is a good discussion of model limits.

## Expected values (from the model, not measurements)

| L (m) | Model T (s), g = 9.82 m/s² |
|---|---|
| 0.40 | 1.268 |
| 0.60 | 1.553 |
| 0.80 | 1.793 |

A well-run trial typically agrees with the model to within about 1-2%. The largest usual cause of disagreement
is L: measuring to the top of the bob instead of its centre shifts L by 15 mm, which is about 1.9% in T at
0.40 m. If measured T is consistently longer than the model at every length, check L and the amplitude first.

## Judging the uncertainty

- The software reports a standard error for each sensor period from the cycle-to-cycle spread.
- The stopwatch period (`t10 / 10`) is good to roughly ±0.02 s.
- Agreement means the difference is comparable to these uncertainties, not that the numbers are identical.

## Known limits of the sensor method

- Each pass must contain at least two samples. The standard firmware's 2 samples per second misses about half
  the passes, so the lesson needs the zone-streaming firmware (15 per second documented). At that rate a pass
  holds two or more samples for the recommended geometry, but a bob swinging fast through a wide view can
  still be missed. The software warns when a cycle is
  about 1.5× too long, which is the signature of a missed pass.
- The period depends on accurate timing of each sample. Until the station's timing has been verified on
  hardware, treat sensor periods as provisional and lean on the stopwatch reference.

## Safety

A small bob over a table. Keep the swing clear of faces and the sensor. Stop if the stand wobbles.
