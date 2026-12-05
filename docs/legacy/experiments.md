# Authoring experiments

An experiment in TOGETHER Science is a folder of plain files. The manifest, `experiment.yaml`, says what students investigate, which instrument channels they need, how the data is analysed, which model it is compared with and how the result is drawn. The app reads that manifest and runs it, so adding an experiment never touches app code.

Packages carry no code on purpose. A package written by one teacher is installed and run by another, so everything that computes has to be something the platform already trusts. Analysis is a graph of named, vetted operators. Models are short expressions read by a safe interpreter. The compiler checks the whole thing against the real instrument before anyone presses Record.

This guide uses the hero package, [`experiments/mechanics.pendulum-period`](../../experiments/mechanics.pendulum-period/experiment.yaml), as its running example. Open it next to this page.

## The ten-minute path

1. Scaffold a folder.

   ```bash
   npm run exp:new -- mechanics.ramp-race --title "How fast does a cart leave a ramp?"
   ```

2. Edit `experiments/mechanics.ramp-race/experiment.yaml`. Start with `title`, `summary`, `learning.question`, then `apparatus.requires`, `variables` and `analysis`.
3. Check it.

   ```bash
   npm run exp:validate -- mechanics.ramp-race
   ```

   Fix every `ERROR` line. Each one names the place in the manifest and usually a concrete fix.
4. Add a labelled fixture (a recorded run or synthetic rehearsal data) under `fixtures/` so others can rehearse without hardware.
5. Run `npm run dev`, open the Studio at `http://localhost:5180/studio`, fork or open your experiment, and rehearse it in the Lab.
6. Pack it with `npm run exp:pack -- mechanics.ramp-race`, or publish it from the Studio.

The rest of this page explains each step and each manifest section.

## Package layout

```
experiments/mechanics.pendulum-period/
  experiment.yaml          the executable manifest (required)
  README.md                overview for other teachers (a warning if missing)
  content/teacher.md       teacher notes, any Markdown under content/
  content/student.md       student sheet
  content/sv/student.md    translations live in a language folder (sv, en-GB, ...)
  fixtures/synthetic-pendulum-L0.40.ndjson   labelled rehearsal data
  assets/                  optional images or 3D models
```

`npm run exp:new` creates `experiment.yaml` from [`experiments/_template`](../../experiments/_template/experiment.yaml), a `README.md`, and two content files, `content/teacher-notes.md` and `content/student-sheet.md`. Any Markdown file name under `content/` is accepted, so the existing packages use `teacher.md` and `student.md`.

The package format accepts exactly these files, and the same rules apply when you validate, pack or install.

| Slot | Paths | Limit |
|---|---|---|
| Manifest | `experiment.yaml` | 256 KiB |
| Overview | `README.md` | 256 KiB |
| Content | `content/*.md`, `content/<lang>/*.md` | 512 KiB each |
| Fixtures | `fixtures/*.ndjson\|csv`, `fixtures/<folder>/*.ndjson\|csv` | 8 MiB each |
| Assets | `assets/*`, `assets/<folder>/*` as png, jpg, webp, gif, svg, glb or gltf | 4 MiB each |
| Whole package | at most 256 files | 32 MiB |

Code files, web pages, executables, nested archives, `<script>` tags, `javascript:` links, SVG event handlers, symbolic links and hidden files are all refused. A file that claims to be a PNG has to start like one. The folder name must equal the manifest `id`.

## The manifest, section by section

### Identity

```yaml
schema: together.experiment/0.1
id: mechanics.pendulum-period
version: 0.1.0
title: How does length set a pendulum's period?
summary: >-
  Time a swinging pendulum with a distance sensor that sees the bob go past, ...
family: mechanics
```

`id` is lower-case `family.name` and never changes for the life of the experiment, because forks and library entries point at it. `version` is three numbers. `family` is one of `mechanics`, `kinematics`, `optics-sensing`, `acoustics`, `thermal`, `environment`, `computing`, `engineering` or `other`.

### learning

The question students answer, the objective, the mode (`guided`, `inquiry`, `mystery` or `demonstration`), prerequisites, age band, an estimated or tested duration, curriculum links and common misconceptions. The pendulum lists four misconceptions, for example that a heavier bob swings faster, and the learner prompts later in the file are written to surface them.

Curriculum links name the framework, code, version and source URL, and carry `reviewed: false` until a teacher has checked the mapping. The library shows that flag rather than presenting a proposed mapping as an official one.

### apparatus

```yaml
apparatus:
  objects:
    - Atech board with VL53L5CX distance sensor
    - Retort stand with a rigid clamp, or a fixed hook, as the pivot
    ...
  requires:
    - id: range
      accepts: [tof.min_distance]
      minRateHz: 8
      why: >-
        The range drops while the bob is inside the sensor's field of view ...
  setup:
    - id: sensor
      text: Raise the sensor on a block ... facing horizontally across the swing plane ...
      check: With the bob at rest the live range reads roughly 60-100 mm.
```

`requires` is the contract with the instrument. Each requirement lists the channel ids it `accepts` in order of preference (they come from [`registry/modules`](../../registry/modules)), a minimum rate if timing matters, and `why`, which is shown to teachers when a station cannot meet it. Alternatives must measure the same quantity. When a station only offers the second choice, the compiler says so with a `CAPABILITY_ALTERNATIVE` tip and readiness becomes `compatible-alternative`.

Every `setup` step can carry a `check`, a short observable test the teacher can perform. The pendulum asks students to hold the bob aside and confirm that the live range reads the backstop, never `32767` (the sensor's "nothing in range" value).

### variables

Every quantity the experiment talks about is a variable with an id, label, quantity kind, unit, role (`independent`, `dependent`, `controlled` or `observed`) and a source. The source is what makes a variable observable, so it gets its own section below.

```yaml
variables:
  - id: range
    quantity: length
    unit: mm
    role: observed
    source: { kind: channel, capability: tof.min_distance }
  - id: length
    quantity: length
    unit: m
    role: independent
    source: { kind: manual, instrument: ruler, resolution: 0.001 }
  - id: period
    quantity: time
    unit: s
    role: dependent
    source: { kind: derived, node: period }
```

### acquisition

```yaml
acquisition:
  trials:
    conditions:
      - variable: length
        values: [0.40, 0.60, 0.80]
        entered: manual
    repeats: 3
  durationS: 20
  minRateHz: 8
  missingData: flag
```

A trial is one recording. `conditions` names the variables that change between trials and the values to use, entered by hand or preset. `repeats` is the number of trials per condition, so the pendulum asks for nine 20-second recordings. `minRateHz` is the slowest sampling the analysis can work with, and the optional `expectedFrequencyHz` (`{ min, max }`) states how fast the signal itself changes, which the compiler uses to catch aliasing. `missingData` is `flag` (bad samples are kept and marked) or `flag-and-exclude` (they are also left out of analysis). Nothing is ever filled in.

### analysis

The analysis is a list of nodes. Each node names an operator, wires its inputs to references, and sets parameters. The compiler orders the nodes so every step only uses earlier results and refuses loops.

```yaml
analysis:
  - id: passes
    op: threshold_events
    inputs: { signal: var:range }
    params: { level: 200, direction: falling, hysteresis: 20 }
  - id: period
    op: period_estimate
    inputs: { events: node:passes }
    params: { select: falling, eventsPerCycle: 2, minCycles: 5 }
  - id: model_period
    op: model_eval
    inputs: { model: model:small_angle, L: var:length }
  - id: residual
    op: residual
    inputs: { measured: node:period, predicted: node:model_period }
  - id: by_length
    op: trial_aggregate
    inputs: { trials: node:period }
    params: { by: [length] }
  - id: power_law
    op: power_fit
    inputs: { y: node:by_length }
```

Read it from the top. The bob entering the sensor's view makes the range fall through 200 mm, so `passes` finds those moments. The bob passes twice per period, so `period` measures across every second pass and refuses with fewer than five full cycles. `model_period` evaluates the small-angle model at the trial's measured length, and `residual` subtracts it. `by_length` groups the nine trial periods by length into means with standard errors, and `power_law` fits `T = a·L^b` to those means.

Most nodes run once per trial. A node whose input is a trial set (such as `trial_aggregate`) runs once across all trials, using the per-trial outputs of the node it reads. Each node's output carries an evidence class. A node fed only by `model_eval` is predicted, a residual is derived, and `unit_convert`, `window` and `grid_select_zone` keep a measurement measured because they only re-express or crop it.

### models

```yaml
models:
  - id: small_angle
    label: Simple pendulum, small-angle approximation
    expression: 2*pi*sqrt(L/g)
    output: { symbol: T, quantity: time, unit: s }
    symbols:
      L: { quantity: length, unit: m, from: var:length }
      g: { quantity: acceleration, unit: m/s^2, value: 9.82 }
    assumptions:
      - Small amplitude (sin θ ≈ θ). ...
    validity: Amplitude below about 10-15° and a bob small compared with L. ...
```

Every symbol in the expression is declared with its quantity and unit, and gets its value either `from` a reference or as a fixed `value`. The compiler checks that the expression's dimensions come out as the declared output unit, so `2*pi*sqrt(L/g)` with metres and metres per second squared must give seconds. Assumptions are shown next to every comparison with the model, which is why the pendulum states the size of each effect rather than just naming it.

`model_eval` takes the model either as an input `model: model:<id>` (as above) or as a parameter `model: <id>`. Inputs named after symbols (here `L`) supply their values, converted to the symbol's unit.

### visualization

```yaml
visualization:
  scene: pendulum
  bindings:
    - { target: string.length, source: var:length, unit: m, evidence: measured }
    - { target: bob.rangeFromSensor, source: var:range, unit: mm, evidence: measured }
    - { target: trace, source: var:range, unit: mm, evidence: measured }
  plots:
    - id: raw
      title: Range over time with detected passes
      kind: timeseries
      x: t
      y: [var:range]
      overlays: [node:passes]
```

`scene` picks one of the scene templates and `bindings` drive its parts from data. Both are covered under [Scene templates and bindings](#scene-templates-and-bindings). Plots are `timeseries`, `scatter`, `bar`, `heatmap` or `spectrum`. `x` is `t` (or `time`, or `f` for a spectrum) or a reference, `y` is a list of references, and `overlays` draws further series on top, such as detected events or a model curve.

### learner

The prediction students commit to before recording (`choice`, `value` or `sketch`), prompts for discussion, hints, roles for group work (by default operator, predictor, observer, analyst and explainer) and a short conclusion. The pendulum asks what happens to the period when the pendulum is made four times longer, with "It doubles" and "It becomes four times longer" among the choices, because those are the answers students actually give.

### safety

A plain description of the scope (what moves, heats or could hurt someone), the supervision level (`none`, `teacher-present` or `teacher-led`) and stop conditions. An empty scope is an error.

### provenance and status

```yaml
provenance:
  authors: [TOGETHER Science]
  license: CC-BY-4.0
  createdWith: hand-authored
  changelog:
    - { version: 0.1.0, note: First version., scope: protocol }
status:
  validation: draft
```

`provenance` records who wrote the experiment, under which licence, how it was made (`hand-authored`, `studio` or `studio-ai-assisted`), the parent it was forked from and a changelog whose entries are scoped `content`, `protocol`, `analysis` or `visual`. `status` holds the validation status, the hardware configurations this exact version ran on (with evidence links) and reviews. See [Validation statuses](#validation-statuses).

## Variables and sources

| Source | YAML | Meaning | Evidence |
|---|---|---|---|
| channel | `{ kind: channel, capability: tof.min_distance }` | Read from an instrument channel, either a requirement id from `apparatus.requires` or a channel id it accepts | measured |
| manual | `{ kind: manual, instrument: ruler, resolution: 0.001 }` | Entered by hand for each trial, with the instrument and its resolution recorded beside the value | measured |
| derived | `{ kind: derived, node: period }` | The output of an analysis node | derived |
| model | `{ kind: model, model: small_angle }` | The output of a model, which makes it a prediction | predicted |
| condition | `{ kind: condition }` | A trial condition set by the experimenter, listed under `acquisition.trials.conditions` | measured |

The compiler traces every variable back to its roots. A variable whose trace ends nowhere (no channel, manual reading or trial condition) is `UNOBSERVABLE_VARIABLE`, and a model variable marked `dependent` or `observed` gets `PREDICTION_AS_MEASUREMENT`, because a model output is never a measurement however it is labelled.

### References

Analysis inputs, model symbols, bindings and plots all point at values with the same four prefixes.

| Reference | Points at |
|---|---|
| `channel:<id>` | An instrument channel or requirement id |
| `var:<id>` | A variable |
| `node:<id>` | An analysis node's output |
| `model:<id>` | A model |

## Operator catalogue

These are the twenty operators in [`packages/operators`](../../packages/operators/src). `describeOperators()` returns the same list (id, version, label, description, inputs and output shape) for tools and the Studio. Every operator is at version 1.0.0. An operator never throws. When it cannot give an honest answer it returns no output and a refusal code, and the Lab shows the refusal message in place of a number.

Every operator can also refuse with `UNKNOWN_OPERATOR`, `BAD_PARAMS`, `MISSING_INPUT`, `BAD_SHAPE` or `UNIT_MISMATCH` when it is wired wrongly. The table lists the refusals specific to each one. Parameters in square brackets are optional, with the default after `=`.

| Operator | Inputs | Params | Output | Refuses with |
|---|---|---|---|---|
| `unit_convert` | `signal`: series, scalar or grid frames | `to` | same shape in the new unit | `UNIT_MISMATCH` or `UNKNOWN_UNIT` when the units are not of one dimension |
| `window` | `signal`: series or grid frames | `t0`, `t1` (s, `t1 > t0`) | samples with `t0 ≤ t ≤ t1` | `INSUFFICIENT_DATA` when nothing falls inside |
| `resample_uniform` | `signal`: series | `rateHz`, [`maxGapS` = 3 × median interval] | series marked resampled, never bridging long gaps | `INSUFFICIENT_DATA` (< 2 samples), `NON_MONOTONIC_TIME`, `BAD_PARAMS` (over a million samples) |
| `moving_median` | `signal`: series | `size` (odd) | smoothed series | only parameter errors |
| `quality_classify` | `signal`: series | [`expectedRateHz`], [`gapFactor` = 3], [`staleRepeats` = 20], [`range`], [`sentinels` = []] | quality report with flags and counts, values unchanged | only parameter errors |
| `robust_summary` | `signal`: series | none | median, MAD, mean, sd, n, min, max | `INSUFFICIENT_DATA` (no usable samples) |
| `threshold_events` | `signal`: series | `level`, [`hysteresis` = 0], [`direction` = both] | events at crossings | `INSUFFICIENT_DATA` (< 2 samples) |
| `zero_crossings` | `signal`: series | [`baseline` = median], [`hysteresis` = auto], [`direction` = both] | events at baseline crossings | `INSUFFICIENT_DATA` (< 3 samples) |
| `peak_detect` | `signal`: series | [`minProminence` = 1.4826 × MAD], [`minSeparationS` = 0], [`polarity` = max] | events at peaks | `INSUFFICIENT_DATA` (< 3 samples) |
| `period_estimate` | `events`: events | [`select` = auto], [`eventsPerCycle` = 1], [`minCycles` = 3, at least 3] | period with standard error and the cycle list | `TOO_FEW_CYCLES` |
| `linear_fit` | `y`: series, xy or aggregate, [`x`]: series | none | slope and intercept with standard errors, r², residuals | `INSUFFICIENT_DATA` (< 3 points or all x equal), `MISALIGNED`, `BAD_SHAPE` (aggregate over two conditions) |
| `power_fit` | `y`: series, xy or aggregate, [`x`]: series | none | exponent and prefactor with standard errors, r² of the log-log line | `NON_POSITIVE_DATA`, `INSUFFICIENT_DATA`, `MISALIGNED`, `BAD_SHAPE` |
| `derivative` | `signal`: series | [`smoothWindow` = 1, odd] | rate of change, always with a noise warning | `INSUFFICIENT_DATA` (< 3 samples), `NON_MONOTONIC_TIME` |
| `fft` | `signal`: series | [`maxJitter` = 0.05], [`detrend` = mean], [`window` = hann] | single-sided amplitude spectrum, peak, resolution and Nyquist frequency | `INSUFFICIENT_DATA` (< 8 or > 65536 samples), `INVALID_SAMPLES`, `NON_MONOTONIC_TIME`, `NON_UNIFORM_SAMPLING` |
| `model_eval` | one input per model symbol: scalar or series | `model`, [`sweep`: `{symbol, from, to, n}`] | scalar, series on the input's time base, or an xy curve for a sweep | `EXPRESSION_ERROR`, `MISSING_INPUT` (a symbol with no value), `MISALIGNED`, `BAD_PARAMS` (sweep with series inputs) |
| `residual` | `measured`, `predicted`: series, scalar or xy of the same dimension | [`timeTolerance` = 1e-6] | measured minus predicted | `UNIT_MISMATCH` (different unit strings), `BAD_SHAPE`, `MISALIGNED` |
| `trial_aggregate` | `trials`: one value per trial | [`by`] | mean, sd, n and standard error per condition group, plus an xy set for one grouping variable | `INSUFFICIENT_DATA` (no usable trials, or a trial missing a condition) |
| `grid_select_zone` | `grid`: grid frames | `zone` (index or `{row, col}`) | series for one zone, invalid zones kept as invalid | `INSUFFICIENT_DATA`, `BAD_PARAMS` (zone outside the grid) |
| `grid_min` | `grid`: grid frames | [`zones`] | smallest valid zone per frame and the zone it came from | `INSUFFICIENT_DATA` |
| `grid_to_points` | `grid`: grid frames of a length | `fovDeg`, `orientation` `{yawDeg, pitchDeg, rollDeg}`, [`frame` = apparatus], [`frames` = all] | 3D points along each zone ray, always flagged as needing calibration | `INSUFFICIENT_DATA` |

Several operators add warnings rather than refusing. `derivative` always warns that differentiation amplifies noise, `resample_uniform` says its values lie between measurements, `fft` reports the Nyquist frequency and flags a peak close to it as a possible alias, and `period_estimate` warns when a cycle differs from the median by more than 25%, which usually means a missed or doubled event.

## Model expressions

Models are parsed by a small recursive-descent interpreter. There is no `eval` and no property access, so an expression can only do arithmetic on its declared symbols.

```
expr    := term (("+" | "-") term)*
term    := unary (("*" | "/") unary)*
unary   := ("+" | "-") unary | power
power   := primary ("^" unary)?        right-associative, and -2^2 = -(2^2)
primary := number | pi | symbol | func "(" expr ")" | "(" expr ")"
func    := sqrt | sin | cos | tan | exp | log | abs
```

`log` is the natural logarithm and `pi` is the only built-in constant (write `exp(1)` for e). Symbols are letters, digits and underscores, starting with a letter or underscore, and every one must be declared under `symbols`. Expressions are limited to 1000 characters and 64 levels of nesting.

The compiler also checks dimensions. Added or subtracted terms must share a dimension, function arguments other than `sqrt` and `abs` must be plain numbers or angles, exponents must be plain numbers, and a quantity with a dimension can only be raised to a fixed number. Temperatures in `degC` or `degF` cannot be multiplied, divided or raised to a power, because those scales have an offset. Use `K` there, or `delta_degC` for a temperature difference.

## Units

Unit strings are parsed, never guessed. Write SI symbols with prefixes (`mm`, `km`, `ms`, `kHz`), products and quotients (`m/s`, `m/s^2`, `N*m`), and the named units the compiler knows, which include `deg`, `rad`, `rev`, `rpm`, `dps`, `Hz`, `min`, `h`, `in`, `ft`, `L`, `degC`, `degF`, `delta_degC`, `delta_degF`, `K`, `gn`, `Pa`, `bar`, `%`, `%RH`, `ppm`, `ppb`, `count`, `dB`, `dBFS`, `dBSPL` and `dBA`. Use `1` for a plain number. Each variable's unit must fit its quantity kind (a `length` in `s` is `UNIT_KIND_MISMATCH`), and wherever two values meet the compiler checks that one converts into the other.

## Scene templates and bindings

A scene is a live 3D picture of the apparatus in which measured parts move with the data. Experiments choose one of four templates from [`packages/scene`](../../packages/scene/src/templates) and bind data to its targets. Templates are pure data and geometry, so the same package draws the same scene in any copy of the app.

| Scene | Target (aliases) | Unit, shape | Evidence allowed |
|---|---|---|---|
| `tof-lattice`, the sensor's 8 × 8 zones as rays with each reading placed where it was measured | `zones` (`lattice.zones`, `tof.zones`) | mm, 8 × 8 grid | measured |
| | `minDistance` (`min_distance`, `tof.min_distance`, `target-plane.distance`) | mm, scalar | measured |
| `pendulum`, a pendulum swinging towards and away from the sensor with the model as a ghost | `string.length` (`L`, `pendulum.length`) | m, scalar | measured |
| | `bob.rangeFromSensor` (`bob.range`, `bob.position.z`) | mm, scalar | measured |
| | `model.angle` (`ghost.angle`, `model.theta`) | rad, scalar | predicted, illustrative |
| | `trace` (`bob.trace`) | mm, series | measured, derived |
| `linear-track`, a target sliding along a rail with its velocity arrow | `target.position` (`target.position.z`, `position`) | m, scalar | measured, derived |
| | `velocity` (`target.velocity`) | m/s, scalar | derived |
| `sensor-bench`, the board on the bench with a target card at the measured distance | `target.distance` (`minDistance`, `distance`, `target.position.z`) | mm, scalar | measured, derived |

A binding names a `target` (its id or an alias), a `source` reference, the `unit` the source is given in (it is converted to the target's unit), an optional `frame`, and an `evidence` class. The compiler checks that the target exists in the chosen scene and that the units convert.

### Evidence classes

Every value on screen carries one of four classes, shown with text and line style and never by colour alone.

- **measured** comes straight from an instrument channel or a labelled manual entry.
- **derived** is calculated from measurements by an operator.
- **predicted** comes from a model, even when the model is evaluated at measured inputs.
- **illustrative** is drawn for orientation only, such as the default string length before one is entered.

Under-claiming is allowed and over-claiming is not. The compiler compares each binding's label with where its source really comes from. Labelling a model output `measured` is an `EVIDENCE_MISLABEL` error, while labelling a calculated value `measured`, or a measurement `predicted`, is a warning with a one-click fix. The scene never moves a measured object to a remembered position when data stops. A stale or missing value is drawn as a gap.

## Fixtures

Fixtures let anyone rehearse an experiment without hardware, and they are where honesty about data is easiest to lose. A fixture must say whether it was recorded on an instrument or generated, by its folder or its file name.

| Label | Put it in, or name it | Shown as |
|---|---|---|
| `physical-recorded` | `fixtures/recorded/` or a name containing `recorded` | Recorded physical |
| `synthetic-fixture` | `fixtures/synthetic/` or a name containing `synthetic` or `rehearsal` | Rehearsal |

An unlabelled fixture is a `FIXTURE_UNLABELLED` error, and the packer stores the label for every fixture in the package metadata. Files are NDJSON with one `{"host_t", "seq", "packet"}` row per line, where `packet` is the board's own wire packet, or CSV. Synthetic files in this repository start with a `fixture-header` packet that states the generator, its parameters and the true value it encodes, so a rehearsal result can be checked against the truth. The pendulum's header, for example, says the true period for L = 0.50 m is 1.4198 s. Rehearsal data is always labelled Rehearsal in the app and is never presented as a measurement.

## Validate and read diagnostics

```bash
npm run exp:validate                              # every experiment
npm run exp:validate -- mechanics.pendulum-period # one or more by id
```

The validator checks the package layout, parses the manifest, checks that the folder name matches the id, and compiles the experiment against every module in `registry/modules`. It exits with status 1 if any experiment has an error, which is how CI keeps the library valid. Here is a report for an experiment whose channel, as recorded in the registry, is slower than the experiment requires.

```
kinematics.constant-speed  0.1.0  "Is it moving at a constant speed?"
  ERROR      Nearest distance (tof.min_distance) gives 2 Hz in the module description, but "range" needs at least 5 Hz.
             where: apparatus > required measurement 'range'  [SAMPLING_RATE_LOW]
             fix:   Accept Zone distances (8x8) (tof.zones) (15 Hz)
             fix:   Slow the experiment down so 2 Hz is enough, then lower the required rate
  TIP        Nearest distance: Closest object anywhere in the field of view: a hand, the table edge or a wall can win over the intended target.
             where: apparatus > required measurement 'range'  [CHANNEL_CAUTION]
  1 error, 0 warnings - readiness: invalid
```

Each diagnostic has a level, a message, a location written with step ids rather than array positions, a stable code in brackets, and often one or more `fix:` lines. In the Studio the same fixes carry a patch that is applied after the teacher approves it.

| Level | Meaning |
|---|---|
| `ERROR` | The experiment cannot run as written. Validation fails. |
| `WARNING` | It runs, but something is likely wrong or misleading. |
| `NEEDS TEST` | Only a hardware test can settle it, such as a channel rate nobody has measured. |
| `TIP` | Advice, including the instrument's documented cautions. |

Readiness summarises the report. Without a connected station the best possible readiness is `rehearsal-only`, since nothing has been checked against a real instrument yet.

| Readiness | Meaning |
|---|---|
| `ready` | Every requirement is met on this station. |
| `needs-calibration` | A channel must be calibrated on this station first. |
| `compatible-alternative` | It runs on an accepted alternative channel. |
| `missing-module` | The only errors are missing capabilities, so connecting the right module would fix it. |
| `rehearsal-only` | It compiles, and there is no live station (none connected, or a recorded or synthetic one). |
| `invalid` | Any other error. |

### Compiler codes

| Code | Level | What it means |
|---|---|---|
| `YAML_SYNTAX` | error | The YAML cannot be read. The message gives the line and column. |
| `SCHEMA_INVALID` | error | A field is missing, has the wrong type or an invalid value. |
| `MANIFEST_TOO_LARGE` | error | The manifest is over 512 KB. |
| `UNKNOWN_FIELD` | warning | A field the schema does not know, usually a typo such as `requries`. |
| `DUPLICATE_ID` | error | An id is used twice in one list. |
| `AMBIGUOUS_ID` | tip | A variable and an analysis node share a name. |
| `CAPABILITY_MISSING` | error | No module (or nothing on this station) provides a required channel. Fixes offer alternatives, manual measurement or rehearsal. |
| `CAPABILITY_ALTERNATIVE` | tip | A requirement is met by a later choice in `accepts`. |
| `CHANNEL_CAUTION` | tip | A documented pitfall of the chosen channel. |
| `RATE_UNVERIFIED` | needs test | The channel's rate is not known on this configuration. |
| `SAMPLING_RATE_LOW` | error | The channel is slower than the experiment's `minRateHz`. |
| `SAMPLING_ALIAS` | error | The signal is faster than half the sampling rate, so it would fold to a false lower frequency. |
| `SAMPLING_MARGINAL` | warning | Fewer than four samples per cycle, so peaks and timing will be rough. |
| `CALIBRATION_REQUIRED` | needs test | The channel must be calibrated on this station. |
| `REF_INVALID` | error | A reference is not written as `channel:`, `var:`, `node:` or `model:`. |
| `REF_UNRESOLVED` | error | A reference points at something that does not exist. Fixes suggest the closest id. |
| `REQUIREMENT_UNDECLARED` | warning | A channel is used but not listed under `apparatus.requires`, so stations cannot be checked for it. |
| `ANALYSIS_CYCLE` | error | Analysis steps form a loop. |
| `OPERATOR_UNKNOWN` | error | No vetted operator has that name. |
| `OPERATOR_PARAMS_INVALID` | error | Parameters do not match the operator's schema. |
| `OPERATOR_INPUT_MISSING` | error | A required input is not wired. |
| `OPERATOR_INPUT_UNEXPECTED` | warning | An input the operator does not use. |
| `OPERATOR_SHAPE_MISMATCH` | error | An input has the wrong shape, such as events where a series is needed. |
| `OPERATOR_DIMENSION` | error | An input has the wrong physical dimension. |
| `OPERATOR_UNIT` | error | The operator's output unit cannot be worked out. |
| `UNIT_UNKNOWN` | error | The unit string is not recognised. |
| `UNIT_KIND_MISMATCH` | error | The unit does not fit the declared quantity kind. |
| `UNIT_MISMATCH` | error | Two connected values cannot be converted into each other. |
| `UNIT_INCONVERTIBLE` | error | A `unit_convert` step's `to` unit measures something different from its input. |
| `AFFINE_TEMPERATURE` | warning or error | A `degC` or `degF` value used where an offset scale gives wrong answers. |
| `MODEL_EXPRESSION_INVALID` | error | The expression cannot be parsed. |
| `MODEL_SYMBOL_UNDECLARED` | error | The expression uses a symbol not declared under `symbols`. |
| `MODEL_SYMBOL_UNBOUND` | error | A symbol has neither `from` nor `value`. |
| `MODEL_DIMENSION` | error | The expression mixes dimensions. |
| `MODEL_OUTPUT_UNIT` | error | The expression's dimension differs from the declared output unit. |
| `UNOBSERVABLE_VARIABLE` | error | A variable traces back to no channel, manual reading or condition. |
| `PREDICTION_AS_MEASUREMENT` | warning | A model output is marked `dependent` or `observed`. |
| `SCENE_UNKNOWN` | warning | The scene is not one of the four templates. |
| `SCENE_TARGET_UNKNOWN` | warning | The scene has no target of that name, so the binding would not show. Fixes suggest the closest target. |
| `BINDING_UNIT_MISMATCH` | error | A binding's unit does not convert to its source's unit, or to the unit the scene target shows. |
| `EVIDENCE_MISLABEL` | error or warning | A binding claims more (or less) than its source can honestly carry. |
| `PLOT_SERIES_UNKNOWN` | error | A plot uses something that is not a variable, node or model. |
| `SAFETY_SCOPE_MISSING` | error | `safety.scope` is empty. |
| `COMPILER_INTERNAL` | warning | One check could not run. The rest of the report still stands. |

Five repair rules recognise classic invalid requests and offer concrete fixes.

| Code | Recognises |
|---|---|
| `UNOBSERVABLE_DIMENSIONS` | 3D motion asked of sensors that see fewer directions, such as 3D velocity from one range channel |
| `UNCALIBRATED_ABSOLUTE` | An absolute quantity from an uncalibrated channel, such as sound pressure in dB SPL from a microphone level |
| `SAMPLING_ALIAS` | A signal far faster than the sampling rate, such as 500 Hz sampled at 10 Hz |
| `MEASUREMENT_CONTEXT` | A reading taken out of context, such as room temperature from an IMU's die temperature |
| `NOISY_DERIVATIVE` | Acceleration from differentiating a noisy position signal |

### Package codes

| Code | Level | What it means |
|---|---|---|
| `MANIFEST_MISSING` | error | No `experiment.yaml`. |
| `FOLDER_MISMATCH` | error | The folder name differs from the manifest `id`. |
| `README_MISSING` | warning | No `README.md`. |
| `UNEXPECTED_FILE` | error | A file that fits no slot of the layout. |
| `DISALLOWED_TYPE` | error | A code or web-page file. |
| `EXECUTABLE_CONTENT` | error | A file that starts like a program, script or nested archive. |
| `EMBEDDED_SCRIPT` | error | A `<script>` tag, frame, `javascript:` link or SVG event handler. |
| `UNSAFE_SVG` | error | An SVG with links, scripts, `url()` styles or embedded content. Only plain drawings are accepted. |
| `TYPE_MISMATCH` | error | An asset whose content does not match its extension. |
| `NOT_TEXT` | error | A text file that is not UTF-8. |
| `FIXTURE_UNLABELLED` | error | A fixture that does not say recorded or synthetic. |
| `UNSAFE_PATH` | error | An absolute, hidden, traversing or oddly named path. |
| `SYMLINK` | error | A symbolic link. |
| `FILE_TOO_LARGE`, `PACKAGE_TOO_LARGE`, `TOO_MANY_FILES` | error | Over a size or count limit. |
| `RESERVED_FILE` | error | `together-package.json`, which only the packer writes. |
| `REGISTRY_INVALID` | warning | A module file in `registry/modules` that is not a valid descriptor. It is skipped. |
| `COMPILER_FAILED` | error | The compiler could not run on this manifest. |

Installing an archive adds checks of its own. `NOT_A_PACKAGE`, `COMPRESSION_BOMB`, `META_MISSING`, `META_INVALID`, `UNSUPPORTED_FORMAT_VERSION`, `UNSUPPORTED_SCHEMA`, `CHECKSUM_MISMATCH`, `FILE_MISSING`, `UNLISTED_FILE`, `DUPLICATE_ENTRY` and `ENCRYPTED_ENTRY` all reject the archive before any file is used.

## Rehearse in the Studio and the Lab

Start the app with `npm run dev` and open `http://localhost:5180/studio`. The Studio offers three ways in, a blank experiment, a fork of a library experiment, or a description for the authoring assistant. It edits the manifest as blocks, recompiles on every change, and lists diagnostics with their fixes. Proposals from the assistant arrive as a diff against the current draft and are compiled at once, so they are held to the same checks as anything typed by hand.

Rehearse opens the draft in the Lab at `/lab/<id>?draft=1`. A draft always runs as Rehearsal, on synthetic or recorded data, and the source indicator says so the whole time. In the Lab a student states a prediction, sets the trial conditions, records, and compares the result with the model in the scene, the plots and the notebook.

## Pack, publish and install

```bash
npm run exp:pack -- mechanics.ramp-race
```

`exp:pack` runs the full check, refuses to pack an experiment with errors, then writes `dist/packages/<id>-<version>.tgpkg` and verifies the archive by unpacking it again. A `.tgpkg` is a zip of the folder plus `together-package.json`, which records the format version, the manifest hash, a sha-256 for every file, each fixture's label and a package hash over all of them. The same files always give the same package hash.

`npm run build` packs every valid experiment into `apps/web/public/library/` with an `index.json` catalog, which is what the hosted library serves. Adding a folder under `experiments/` is therefore all it takes to publish to the library.

From the Studio, Publish bumps the version (patch for a small fix, minor for new content, major for a changed method), appends a changelog entry, and either downloads the `.tgpkg` or installs it in this browser. On another computer, drop the `.tgpkg` onto the Library. Unpacking checks names, sizes, types, checksums and the schema version before anything is shown, and the installed experiment runs on the same runtime as the original.

## Forks and versions

A fork is a new experiment that remembers exactly where it came from. Forking `mechanics.pendulum-period` as "Ms Ek" gives `mechanics.pendulum-period-ms-ek` at version `0.1.0`, with `provenance.parent` set to the parent's id, version and manifest hash. You can instead fork into the next minor version of the same id.

A fork never inherits evidence. It starts at `draft` with no hardware-tested records and no reviews, because those belong to the version they were gathered on. The same rule applies to new versions. The library's semantic diff groups changes by what they mean for a classroom, and a change to the protocol, analysis or apparatus resets the status to `draft`, while a wording change keeps it (a hardware-tested version drops back to `compiled`).

## Validation statuses

| Status | Meaning |
|---|---|
| `draft` | Being written. No claims. |
| `schema-valid` | The manifest parses and matches the schema. |
| `compiled` | It compiles without errors against the module registry. |
| `rehearsal-tested` | It has been run end to end on rehearsal data and the analysis gave the expected result. |
| `hardware-tested` | This version ran on a real station. `status.hardwareTested` names the configuration hash, board, date and evidence, and the library shows the board and hash next to the badge. |
| `teacher-reviewed` | A teacher reviewed it. `status.reviewedBy` records the role, date and note. |
| `withdrawn` | No longer recommended. Kept so that old runs still resolve. |

The status is a claim about one version, so it is written down with its evidence rather than inferred. The library shows "Hardware-tested (no record attached)" for a hardware-tested status without a record.

## Before you publish

- [ ] `npm run exp:validate -- <id>` shows no errors, and you have read every warning.
- [ ] Every variable has a source, and every model symbol has a unit and a value or a `from`.
- [ ] Bindings are labelled with the evidence class their source really has.
- [ ] Fixtures are labelled recorded or synthetic, and synthetic ones state the truth they encode.
- [ ] `safety.scope` describes what moves, heats or could hurt someone.
- [ ] `status.validation` claims only what has been done.
