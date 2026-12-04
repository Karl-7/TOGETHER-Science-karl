# Find the hidden length

`mechanics.hidden-length` · mystery · about 30 min (estimated) · ages 14-19

The pivot of a pendulum is hidden. Students measure the period with the distance sensor exactly as in
`mechanics.pendulum-period` (passes, every second pass = one period, ≥ 5 cycles), then invert the small-angle
model: `L = g·T²/(4π²)`. Only after committing to a value with an uncertainty do they open the box and measure
the true length with a ruler.

## Uncertainty

Because L ∝ T², the relative uncertainty in L is about twice that of T: u(L)/L ≈ 2·u(T)/T. A period good to
0.5% gives a length good to about 1%, i.e. ±6 mm at 0.62 m. The finite amplitude makes the measured period
slightly long, so the inferred length is slightly long too (about +0.4% at 11°); this is small compared with
typical classroom uncertainty but is the systematic direction to look in if the reveal comes out short.

The `check` node (ruler minus inferred) only has a value after the reveal; until then the app shows it as
not yet available, never as zero.

## What it needs from the hardware

Same as `mechanics.pendulum-period`: `tof.min_distance` at ≥ 8 Hz with good per-sample timing. **Pending
hardware test.**

## Fixtures

`fixtures/synthetic-pendulum-hidden.ndjson`: **synthetic** 30 s rehearsal run. Its header states the true
length and period, so it is for teachers rehearsing the software, not for students. Not a measurement.

## Validation state

`draft`.
