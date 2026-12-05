# Teacher guide: How repeatable is the sensor?

## Aim

Students characterise an instrument the way an engineer would: the spread of repeated readings
(repeatability), the error against an independent ruler (bias), and how both change with distance. This is
the honest groundwork for every other experiment that uses the sensor.

## Set-up (10 min)

- Raise the board on books or a box so the sensor window is **at least 25 cm above the table**, level and
  pointing along the table. The sensor reports the nearest thing in a view about 45° wide; raised, the table
  stays out of that view up to 600 mm.
- Tape measure flat on the table, **zero directly below the sensor window**. Check from the side with a set
  square. This is where most systematic error comes from.
- Tape marks at 100, 200, 300, 450 and 600 mm.
- With no card, the reading should stay above 700 mm or show "no target". If not, something nearer is in view.

## Running it (about 25 min)

- Card upright, face square to the sensor, hands off, record 30 s. The standard firmware sends a reading
  every 500 ms, so a trial has about 60 readings.
- Three trials per distance. Lift the card away and put it back between trials: that is what makes the trials
  independent.
- Students stand beside the line, never in front of the sensor.
- For each trial, note the card, its orientation, what is behind it, the lighting and the time.

## What to look for

- Bias = mean reading minus ruler distance. Repeatability = standard deviation of the readings in a trial.
- Spread may grow with distance; the bias may not be constant. Results depend on the card, the light and the
  module, so the class's own numbers are the result. No expected values are given on purpose.
- Many "no target" readings in a trial are a finding, not a failure. Note them, repeat the trial, and keep both.

## Uncertainty, in plain words

- Uncertainty of one trial's bias: standard deviation ÷ √(number of readings).
- At one distance: how much the three trial biases differ (standard deviation ÷ √3), combined with about
  1 mm for the ruler and the zero placement.
- A full result reads like: "At 300 mm the bias was +5 mm ± 2 mm (3 trials, 178 valid readings, 2 'no target')."
  That sentence is an example of the format, not an expected value.

## Discussion

- Resolution (1 mm) vs repeatability vs bias.
- Why does averaging 60 readings make the mean more certain but leave the bias untouched?
- Could you correct readings with the fitted bias line? Only for this card, distance range and setup.

## Safety

The sensor's infrared emitter is a Class 1 laser product: eye-safe in normal use. Keep the raised board stable
and the USB cable out of walkways.
