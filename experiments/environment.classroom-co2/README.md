# Draft (untested): how fast does a classroom fill with CO₂?

`environment.classroom-co2` · **draft, documented-untested**

**This package has not been run.** The SCD40 module is in the registry from vendor documentation only
(`documented-untested`, documented rate 0.2 Hz). Its presence and behaviour on a station are unknown. The
package must not be presented as tested.

## Design

Log CO₂ for a 45-minute lesson. Fit a straight line to the closed-room phase (minutes 5-25 by protocol) for
the rate of rise in ppm/s (×60 for ppm/min). Mark crossings of 1000 ppm, a level widely used as a sign that
ventilation should be improved. Then air the room and watch the fall.

## Reference and honest limits

- There is no practical independent CO₂ reference in a classroom. The outdoor-air check (about 420-450 ppm) is
  a sanity check of the sensor's offset, not a calibration.
- The manufacturer's stated accuracy for this sensor type is of the order of ±(50 ppm + 5% of reading); it
  also self-calibrates on the assumption that it regularly sees fresh air, which a sensor kept indoors may not.
- Breathing near the sensor gives spikes; the window fit is robust to a few, not to many.
- The closed-phase window is fixed by protocol; if the room was opened during it, the fit is not meaningful.

## Needs from hardware

`co2.ppm` from the SCD40, confirmed present, at ≥ 0.1 Hz.
