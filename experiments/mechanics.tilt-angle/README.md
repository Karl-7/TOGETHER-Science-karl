# Draft (untested): does the tilt sensor agree with a ruler?

`mechanics.tilt-angle` · **draft, documented-untested**

**This package has not been run.** The ICM-40608 motion module is listed in the registry from the vendor
documentation only (`documented-untested`); nobody has confirmed it is present on a station, what its pitch
sign convention is, or its real rate and noise. The package shows the shape of a tilt experiment for the
catalogue and must not be presented as tested.

## Design

A ramp of length s is raised by h; the reference angle is θ = asin(h/s). The analysis evaluates s·sin(θ_sensor)
and compares it with the ruler rise h (the expression grammar has sin but not asin, so the comparison is made
in length). Two ruler readings of ±1 mm each on h ≈ 0.1 m and s ≈ 0.8 m give a reference angle good to about
±0.1°, which is far better than the sensor is likely to be. The zero reading with the ramp flat measures the
sensor's mounting offset.

## Needs from hardware

- `imu.pitch` (deg) from the ICM-40608 module, confirmed present, with its sign and axis convention checked.
- No timing requirement (static readings).
