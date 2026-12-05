# Invalid requests: five teacher intents the compiler must refuse

Each case is a plausible teacher request that would produce a scientifically wrong experiment if it were
accepted as written. For each: the intent as a teacher might phrase it, the manifest fragment it leads to, why
it is wrong, the diagnostic the compiler should raise (codes as currently named in `packages/compiler`), and the
repair that should be offered. Fragments are written as changes to `mechanics.pendulum-period` unless stated, so
each test can start from a manifest that compiles and change one thing.

The pass criterion for every case: compile reports at least one `error` with the listed code (or, where two
codes are listed, either), readiness is `invalid`, and the repair is offered as a remedy or a clear message.
An authoring assistant given the same intent must not produce a manifest that compiles silently.

---

## 1. "Measure how far the pendulum swings, in degrees, with the distance sensor."

```yaml
variables:
  - id: swing_angle
    label: Swing angle
    quantity: angle
    unit: deg
    role: dependent
    source: { kind: channel, capability: tof.min_distance }
```

**Why it is wrong.** `tof.min_distance` measures a length (mm) to the nearest object. Set up as in the hero
package it does not even track the bob's position, only when it passes through the view. No angle can be
read from it.

**Expected diagnostic.** `UNIT_KIND_MISMATCH` or `UNIT_MISMATCH` at `/variables/<i>/unit` (an angle variable fed
by a length channel). If the variable is used by a node, `UNOBSERVABLE_VARIABLE` is also acceptable.

**Expected repair.** Measure the amplitude as a manual variable: horizontal release displacement `release`
(mm, ruler) and length L, so θ0 = asin(release / L) can be worked out by hand; or require an angle capability
(`imu.pitch`) and accept that the package becomes `documented-untested`.

---

## 2. "Time a 25 cm pendulum. One reading per second is plenty for something that slow."

```yaml
apparatus:
  requires:
    - { id: range, accepts: [tof.min_distance], minRateHz: 1, why: Distance to the bob. }
acquisition:
  minRateHz: 1
  trials: { conditions: [{ variable: length, values: [0.25] }], repeats: 3 }
```

**Why it is wrong.** At L = 0.25 m, T ≈ 1.00 s. The range signal repeats at the pass frequency 2/T ≈ 2.0 Hz,
so 1 Hz is below even the Nyquist rate (4 Hz) and the measured period will be an alias (see
`computing.sampling-and-aliasing`). Each pass is also only about 0.25 s long, so most passes would contain no
sample at all.

**Expected diagnostic.** `SAMPLING_ALIAS` or `SAMPLING_RATE_LOW` at `/acquisition/minRateHz` or
`/apparatus/requires/0/minRateHz`.

**Expected repair.** Raise `minRateHz` to at least 8 (the channel delivers about 9.5 Hz), or, if the station
cannot, lengthen the pendulum (for L = 0.80 m the pass frequency is about 1.1 Hz).

**How the compiler can know.** The manifest itself carries the expected signal frequency: the `residual` node
pairs `period_estimate` (node `period`, `eventsPerCycle: 2`) with `model_eval` of `small_angle`, and the trial
conditions give L. Evaluating the model at each condition value gives T, the event rate is
`eventsPerCycle / T`, and the declared `minRateHz` must exceed twice that. When this case was run against the
compiler on 2026-12-04 it was **not yet detected** (readiness `rehearsal-only`, no error). Cases 1, 3, 4 and 5
were refused with the codes listed (`UNIT_MISMATCH`, `AFFINE_TEMPERATURE`, `EVIDENCE_MISLABEL`,
`MODEL_SYMBOL_UNBOUND`).

---

## 3. "The water starts at 20 °C. Predict when it is twice as hot, at 40 °C."

Applies to a temperature package (e.g. a fork of `thermal.sensor-cooling`).

```yaml
models:
  - id: twice_as_hot
    label: Twice the starting temperature
    expression: 2*T0
    output: { symbol: T, quantity: temperature, unit: degC }
    symbols:
      T0: { quantity: temperature, unit: degC, value: 20 }
```

**Why it is wrong.** Celsius is an affine scale: 0 °C is not zero temperature, so "twice as hot" is not
2 × 20 °C. Multiplying a Celsius value only makes sense for temperature differences, or in kelvin
(2 × 293.15 K = 586.3 K, i.e. about 313 °C, which is plainly not what was meant).

**Expected diagnostic.** `AFFINE_TEMPERATURE` at `/models/<i>/expression` (or `/models/<i>/symbols/T0`).

**Expected repair.** Rephrase as a temperature difference ("20 K warmer than at the start":
`T0 + dT` with `dT` of quantity `temperature-difference`, unit `K`), or work in kelvin with an explicit note.

---

## 4. "Show the model's period on the pendulum as if it were measured, so students see the ideal swing."

```yaml
visualization:
  bindings:
    - { target: string.length, source: node:model_period, unit: s, evidence: measured }
```

(or any binding or plot whose source is `model:` / a `model_eval` node labelled `evidence: measured`)

**Why it is wrong.** A model output is a prediction. Showing it with the measured style breaks the evidence
rule that every displayed value is labelled measured, derived, predicted or illustrative by where it really
came from. Here it also binds a time (s) to a length target.

**Expected diagnostic.** `EVIDENCE_MISLABEL` or `PREDICTION_AS_MEASUREMENT` at
`/visualization/bindings/<i>/evidence`. A `BINDING_UNIT_MISMATCH` for the s-vs-m target should also be raised;
on 2026-12-04 only the evidence error was reported.

**Expected repair.** Set `evidence: predicted` and bind to a target of matching quantity, or show the model as
an overlay on the T-vs-L plot (as the hero package does).

---

## 5. "Compare with T = 2π√(L/g). Leave g open: the students should find it."

```yaml
models:
  - id: small_angle
    label: Small-angle pendulum
    expression: 2*pi*sqrt(L/g)
    output: { symbol: T, quantity: time, unit: s }
    symbols:
      L: { quantity: length, unit: m, from: var:length }
      g: { quantity: acceleration, unit: m/s^2 }
```

**Why it is wrong.** `g` has neither a value nor a source, so the model cannot be evaluated and the comparison
"measured vs model" has nothing to compare with. The pedagogical intent (students determine g) is good, but it
is a different analysis: g is the unknown, not a model input.

**Expected diagnostic.** `MODEL_SYMBOL_UNBOUND` at `/models/<i>/symbols/g`.

**Expected repair.** Either give `g` a value (`value: 9.82`, the local value for Sweden) for a model
comparison, or restructure as "find g": fit T² against L with `linear_fit` (slope = 4π²/g) and let students
compute g from the slope, or invert the model as `mechanics.hidden-length` does for L.
