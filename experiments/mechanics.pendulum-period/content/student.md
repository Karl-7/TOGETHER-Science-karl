# How does length set a pendulum's period?

The **period** T is the time for one complete swing: out, back, and to where it started.

## Predict first

If you make the pendulum **four times longer**, what happens to its period? Choose before you measure.

## Set up

1. Measure the length **L from the pivot to the centre of the bob** with the ruler. Write it in metres, to the
   nearest millimetre (for example 0.400 m). Ask a partner to check the reading.
2. Pull the bob 75 mm to the side (use the tape mark) and let go. Do not push it.
3. Wait for two or three swings, then press **Record**.

## What the graph shows

The sensor measures the distance to the nearest thing it can see. When the bob is in front of the sensor the
distance drops; when the bob swings away, the sensor sees the backstop again.

Watch the bob and the graph together. **How many dips are there in one full swing?** Explain why.

The software finds the moments the bob enters the view and uses every second one, so each period is measured
from one pass to the next pass **in the same direction**.

## Measure

For each length (0.40, 0.60 and 0.80 m):

- Record 3 trials with the sensor.
- In one of them, also time **10 full swings** with the stopwatch. Start on a swing through the bottom and
  count "zero", stop on "ten" in the same direction. Divide by 10.

## Compare

1. Does your stopwatch period agree with the sensor period? Give the difference in seconds and in percent.
2. Calculate the model value `T = 2π·√(L/g)` with g = 9.82 m/s². Which measurement is closer?
3. Is the difference bigger or smaller than the spread of your three repeats?
4. Look at the graph of T against L. Is it a straight line through the origin?

## Go further

Fit `T = a·L^b`. Is b close to 0.5? What does b = 0.5 mean in words?

## Things that can go wrong

- The bob does not leave the view at the ends of the swing: release from a little further out.
- A dip is missing: the sensor may be too far away. Move it closer.
- L measured to the top of the bob: your model value will be off by over a percent.
