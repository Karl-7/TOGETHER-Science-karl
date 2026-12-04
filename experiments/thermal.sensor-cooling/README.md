# Draft (untested): how does a warm sensor cool down?

`thermal.sensor-cooling` · **draft, documented-untested**

**This package has not been run.** The AHT20 module is in the registry from vendor documentation only
(`documented-untested`, documented rate 0.5 Hz). Its presence, response time and noise on a station are
unknown. The package must not be presented as tested.

## Design

Newton's law of cooling: dT/dt = −(T − T_surr)/τ. Plotting the rate against T should give a straight line with
slope −1/τ that crosses zero at the surroundings' temperature, which can be checked against an independent room
thermometer. Temperatures are converted to kelvin before differentiating so the rate is a temperature
difference per second, not an affine Celsius quantity.

Body heat is used on purpose: no hot water near electronics. The sensor measures its own package temperature,
which includes the board's heat capacity and any self-heating, so τ describes "sensor plus board", not the air.

## Honest limits

- At 0.5 Hz with 0.01-0.1 K noise the derivative is noisy; the median filter and smoothing window help but the
  fit over the whole cooling curve does the real work.
- The hand also adds moisture; the humidity channel is not used.

## Needs from hardware

`climate.temperature` (degC) from the AHT20, confirmed present, at ≥ 0.2 Hz.
