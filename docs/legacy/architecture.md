# Architecture

TOGETHER Science is a browser app built on a set of small TypeScript packages, plus a local Python bridge for instruments on USB. Every package is typed against one protocol, so a sample from a board, a manifest from the library and a run record on disk all have exactly one definition.

## Data flow

```mermaid
flowchart LR
  subgraph instrument["Instrument"]
    board["Atech board<br/>and modules"]
  end
  subgraph inputs["Sources"]
    bridge["bridge/bridge.py<br/>serial, replay, simulate"]
    serial["WebSerialAdapter<br/>(Chromium, no bridge)"]
    fixtures["Fixtures<br/>recorded or synthetic"]
  end
  subgraph runtime["@together/runtime"]
    adapters["Adapters<br/>BridgeAdapter, RecordedAdapter,<br/>SyntheticAdapter"]
    normalize["normalizeAtechPacket<br/>event key to channel, quality flags"]
    runs["RunManager"]
    store[("RunStore<br/>append-only samples<br/>IndexedDB")]
    analysis["executeAnalysis<br/>vetted operators"]
  end
  subgraph authoring["Authoring"]
    manifest["experiment.yaml"]
    compiler["@together/compiler"]
    registry["registry/modules<br/>ModuleDescriptor JSON"]
    report["CompileReport<br/>readiness, channels, plan"]
  end
  subgraph view["What students see"]
    scene["@together/scene<br/>resolveFrame to 3D scene"]
    plots["Plots, comparison,<br/>notebook"]
  end
  subgraph library["@together/library"]
    pack["packExperiment<br/>.tgpkg"]
    unpack["unpackExperiment<br/>checks everything"]
  end

  board -->|"USB serial, NDJSON"| bridge
  board -->|"USB, Web Serial"| serial
  bridge -->|"ws://127.0.0.1:8787<br/>BridgeMessage"| adapters
  serial --> normalize
  fixtures --> adapters
  adapters --> normalize
  normalize -->|"Sample"| runs
  runs --> store
  store -->|"RunRecord and samples"| analysis
  manifest --> compiler
  registry --> compiler
  compiler --> report
  report -->|"resolved channels, plan"| analysis
  analysis -->|"derived outputs with evidence class"| scene
  analysis --> plots
  manifest --> pack
  pack -->|"file or library index"| unpack
  unpack -->|"same manifest, same runtime"| compiler
```

An instrument reaches the app in one of two ways. On any browser, the bridge reads the board over USB serial and serves normalized samples on `ws://127.0.0.1:8787`. On a Chromium browser, the Web Serial adapter reads the board directly. Recorded and synthetic fixtures take the same path through the runtime, so a rehearsal exercises every step a live run does, and the source label travels with each sample to the screen.

The compiler is the gate between a manifest and a run. It resolves each requirement to a channel on the connected station (or in the module registry when no station is connected), checks units, sampling, calibration, observability and evidence labels, and orders the analysis graph. The runtime then executes that plan over the run's samples, trial by trial, and the scene and plots draw the results with their evidence classes.

## Invariants

These rules hold everywhere in the codebase, and the reasons behind them are why the system is shaped the way it is.

### Four evidence classes

Every displayed value is `measured`, `derived`, `predicted` or `illustrative`, and every sample carries a source kind, `physical-live`, `physical-recorded`, `synthetic-fixture` or `theoretical`. A classroom comparison between a measurement and a model is only worth something if nobody can mistake one for the other, so the labels are part of the data, not the styling. The runtime assigns each analysis output a class from its inputs (a model evaluation is predicted even at measured inputs), the scene refuses a binding that claims more than its source can carry, and the UI shows the class in text and line style rather than colour alone. Synthetic data is labelled Rehearsal wherever it appears.

### Append-only runs

A `RunRecord` is evidence. Samples are written at an explicit index and a store refuses to overwrite an index that already exists. Excluding or interrupting a trial appends a revision note instead of deleting anything, derived outputs are recomputable from the raw samples, and gaps stay gaps because nothing is ever interpolated into the record. The scene follows the same rule on screen, where a dynamic object with no current data is drawn as a gap rather than at its last known position.

### No code in packages

An experiment package is YAML, Markdown, fixtures and images. Analysis is a graph of named operators from `@together/operators`, models are expressions for a sandboxed interpreter, and the package format rejects code files, executables, scripts embedded in Markdown or SVG, and anything outside the layout. Teachers share packages freely, so a package from a stranger has to be safe to open by construction rather than by review.

### Offline execution

Compiling, analysis, scene resolution, packing and unpacking are all plain TypeScript that runs in the browser. The library is a set of static files (`library/index.json` plus one `.tgpkg` per experiment), the run store is IndexedDB, and the bridge listens on 127.0.0.1 only. The one network service is the optional authoring assistant (`/api/author`), and the Studio works without it. A service worker in `apps/web/public/sw.js` precaches the app shell, never caches `/api`, and keeps installed library packages across app updates, so installed experiments keep running when the school's connection is down. Registering it from the app (`registerOffline` in `apps/web/src/offline`) is planned.

## Package map

| Package | Role | Key exports |
|---|---|---|
| [`packages/protocol`](../../packages/protocol/src/index.ts) | Every shape that crosses a module boundary, as zod schemas. Additive changes only. JSON Schema copies live in [`docs/schema`](../schema). | `ExperimentManifest`, `Sample`, `StationProfile`, `ModuleDescriptor`, `CompileReport`, `RunRecord`, `BridgeMessage`, `BridgeCommand` |
| [`packages/units`](../../packages/units/src/index.ts) | Exact dimensional analysis and conversion, including affine temperatures. | `parseUnit`, `convert`, `sameDimension`, `unitMatchesKind`, `formatQuantity` |
| [`packages/operators`](../../packages/operators/src) | The twenty vetted analysis operators and the safe expression interpreter. | `OPERATORS`, `runOperator`, `checkOperator`, `describeOperators` |
| [`packages/compiler`](../../packages/compiler/src) | Manifest parsing, capability resolution, unit, sampling, observability and evidence checks, repair rules. | `parseManifest`, `compile`, `hashManifest`, `traceVariable`, `REPAIRS` |
| [`packages/runtime`](../../packages/runtime/src) | Adapters, event-key normalization, station state, run manager, run store, analysis execution, export. | `BridgeAdapter`, `WebSerialAdapter`, `RecordedAdapter`, `SyntheticAdapter`, `normalizeAtechPacket`, `RunManager`, `IndexedDbRunStore`, `executeAnalysis` |
| [`packages/scene`](../../packages/scene/src) | Scene templates as pure data, binding validation and frame resolution, with no rendering dependency. | `SCENE_TEMPLATES`, `validateBinding`, `resolveFrame` |
| [`packages/library`](../../packages/library/src) | Package format, `.tgpkg` pack and unpack, forks, semantic diff, catalog index, terminal rendering of diagnostics. | `packExperiment`, `unpackExperiment`, `forkManifest`, `diffManifests`, `buildIndex` |
| [`packages/planner`](../../packages/planner/src) | Which experiments a school can run with the modules it owns, and which kit covers a set of goals. | `coverage`, `planKits`, `bruteForce` |
| [`packages/authoring`](../../packages/authoring/src) | Server handler for the authoring assistant, with a daily spend cap and per-IP rate limits. Its output is always recompiled in the browser. | `handleAuthor`, `authorRequestSchema`, `authoringStatus` |
| [`packages/conformance`](../../packages/conformance/src) | Checks for a new instrument module, from its descriptor and from a recorded capture replayed through the runtime, and the experiments it would make runnable. | `checkDescriptor`, `checkCapture`, `coverageImpact` |
| [`packages/discovery`](../../packages/discovery/src) | Competing student hypotheses, fitted and ranked, with an honest verdict on whether the data can tell them apart and the most informative next trial. | `fitHypothesis`, `compareHypotheses`, `nextTrial` |

Everything outside `packages/` lives in these folders.

| Path | Role |
|---|---|
| [`apps/web`](../../apps/web/src) | The React app. Each space has its own folder (`lab`, `studio`, `library`, `classroom`, `kits`, `evidence`, `atlas`, `compare`, `virtual` for the Sandbox, `equations`, `print` for setup cards, `discovery` for the hypothesis arena), with the 3D renderers in `scene`, translations in `i18n`, offline support in `offline`, and the frame and shared state in `shell` and `state`. |
| [`api`](../../api) | Vercel functions, `author.ts` and `health.ts`. `scripts/api-dev.mjs` serves the same handlers locally on port 5190. |
| [`bridge`](../../bridge) | The local Python bridge, its tests and its [README](../../bridge/README.md). |
| [`firmware/stream-tof`](../../firmware/stream-tof) | A firmware profile that streams every 8 × 8 distance frame with a device timestamp and frame counter. |
| [`registry`](../../registry) | One `ModuleDescriptor` JSON per instrument module, plus the raw SDK output each one was written from. |
| [`experiments`](../../experiments) | Experiment packages, one folder each. See [experiments.md](experiments.md). |
| [`fixtures/recorded`](../../fixtures/recorded) | Real captures from a board, used as regression data. |
| [`evidence`](../../evidence) | Measured rates, firmware build logs and hashes that back claims made in the registry and the app. |
| [`scripts`](../../scripts) | The experiment CLI (`exp-new`, `exp-validate`, `exp-pack`), the library build, the conformance CLI, the deploy check and the schema generator. |

## How a run works

1. The Lab loads a manifest from the library (or a Studio draft) and compiles it against the connected station. The report gives readiness, the channel chosen for each requirement and the analysis order.
2. An adapter connects and describes the station as a `StationProfile`, whose configuration hash identifies the exact board, firmware and modules.
3. Recording starts a trial. The run manager appends every sample with its source kind, clock domain and quality flags, and the trial records its conditions, manual readings and the student's prediction.
4. After each trial, `executeAnalysis` runs the operators in plan order. Per-trial nodes run on that trial's samples and across-trial nodes such as `trial_aggregate` run on the per-trial results. A refusal (too few cycles, uneven sampling) is shown as a refusal, never as a number.
5. The scene resolves each frame from the bound values, and the plots and comparison panel show measured, derived and predicted values side by side.

## Station states

The runtime and the bridge share one set of station states, so the app can always say plainly what the instrument is doing. They are `disconnected`, `permission-required`, `connected-unverified`, `configuration-mismatch`, `calibration-required`, `ready`, `recording`, `interrupted`, `recovering` and `completed`. Samples that stop arriving while connected are reported as stale rather than silently held on screen.
