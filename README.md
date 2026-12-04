# TOGETHER Science

**A physical laboratory for every classroom.** Students predict, move a real object, watch the real measurement drive a live scientific scene, and compare it with a model. Teachers write new experiments without code, the compiler checks them against the actual instrument, and the result is a portable package that runs the same way in any other classroom.

[![CI](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml/badge.svg)](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20+](https://img.shields.io/badge/node-%3E%3D20-339933.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6.svg)

## Demo

<!-- DEMO: put the hero screenshot at docs/media/hero.png and replace LIVE_URL below with the deployed address. -->

![The Lab: a pendulum swinging past a distance sensor, with the measured bob, the model ghost and the period plot](docs/media/hero.png)

The live site is at [LIVE_URL](LIVE_URL). It runs the library in rehearsal on labelled recorded or synthetic data. Connecting a real instrument works from a local install (see [Getting started](#getting-started)).

## What it does

TOGETHER Science turns modular Atech instruments (a board with plug-in sensor modules) into a classroom laboratory. The app is organised into six main spaces.

- **Lab.** A guided investigation on one screen. The live phenomenon fills the stage as a 3D scene driven by the sensor, and a rail beside it walks a group through question, prediction, conditions, recording and result, with plots, a comparison against the model and a notebook.
- **Studio.** Where teachers author experiments as editable blocks, with diagnostics recompiled on every change, an optional authoring assistant whose proposals arrive as a reviewable diff, rehearsal in the Lab, and publishing as a versioned package.
- **Library.** Browse experiments by question, family and validation status, see what each needs and whether this station can run it, follow forks back to their parents, and install a `.tgpkg` by dropping it on the page or opening a share link. Separate workspaces keep one browser's catalogs apart.
- **Classroom.** Run a lesson with several groups. Groups use made-up names and everything stays on the device. When there are fewer instrument stations than groups, a rotation lets some groups measure while the others predict and rehearse, and a projector mode shows the class view.
- **Kits.** Start from the modules a school owns, see which experiments they make runnable and which single module would unlock the most, and plan a kit for a class. Instrument makers can paste a module description here to check it.
- **Evidence.** Every claim the product makes, with its status, the evidence behind it, the method and its limitations.

Around them sit a few more views. **Atlas** draws curriculum goals, methods, experiments, quantities and instruments as one graph built from package and registry metadata. **Compare** checks two independent runs of the same package for compatibility and compares them condition by condition against their combined uncertainty. **Sandbox** is a virtual bench for rehearsing without hardware, driven by a forward model and labelled as rehearsal throughout. Each experiment also gets its models as live equations, printable setup cards and worksheets, and a hypothesis arena where students commit competing hypotheses before measuring. The interface is available in English and Swedish.

Under all of it sits one rule. Every value on screen is labelled **measured**, **derived**, **predicted** or **illustrative**, in text and line style rather than colour alone, and rehearsal data is always labelled Rehearsal.

## How it works

```mermaid
flowchart LR
  board["Atech board"] -->|"USB serial"| bridge["Local bridge<br/>ws://127.0.0.1:8787"]
  board -->|"Web Serial"| runtime
  bridge --> runtime["Runtime<br/>normalize, record, analyse"]
  fixtures["Recorded or synthetic<br/>fixtures"] --> runtime
  manifest["experiment.yaml"] --> compiler["Compiler<br/>checks against the instrument"]
  registry["Module registry"] --> compiler
  compiler -->|"plan"| runtime
  runtime --> scene["3D scene, plots,<br/>model comparison"]
  manifest --> package[".tgpkg package"] -->|"install anywhere"| compiler
```

An experiment is a YAML manifest that declares the question, the instrument channels it needs, its variables, an analysis graph of vetted operators, a model written in a safe expression language, and how the scene and plots are bound to data. Before a run, the compiler resolves each requirement to a channel on the connected station and checks units, sampling rates, calibration, whether every variable can actually be observed, and whether every scene element is honestly labelled. When something is wrong it says where and offers a fix.

During a run, samples arrive from the bridge, from Web Serial or from a labelled fixture, and the runtime normalizes them, appends them to the run record and executes the analysis. Operators refuse rather than guess, so too few cycles or uneven sampling produce a clear refusal instead of a number. Packages contain no code, which is what makes it safe for one teacher to install another teacher's experiment.

The full picture is in [docs/architecture.md](docs/architecture.md).

## Tech stack

- **TypeScript** throughout, as npm workspaces of small packages under `packages/`.
- **React 18** with **Vite 5** for the web app, **three.js** with **React Three Fiber** and **drei** for the scenes, **uPlot** for plots and **zustand** for state.
- **zod** for the protocol, with generated **JSON Schema** in `docs/schema`, **yaml** for manifests, **fflate** for package archives and **IndexedDB** (via `idb`) for run storage.
- **Python 3.12** for the local bridge, with **pyserial**, **websockets** and the Atech SDK (`atech`).
- **Vitest** for unit tests, **Playwright** for end-to-end journeys, **GitHub Actions** for CI and **Vercel** for hosting.

## Getting started

### Prerequisites

- Node.js 20 or newer (CI runs 20 and 22).
- For a real instrument, Python 3.12 and an Atech board with a distance sensor module.
- A Chromium-based browser for Web Serial. Other browsers connect through the bridge.

### Install and run

```bash
git clone https://github.com/FIXATHON26/TOGETHER-Science.git
cd TOGETHER-Science
npm ci
npm run dev
```

Open http://localhost:5180. Without an instrument the app runs in rehearsal on labelled data, which is enough to try every space. To serve the experiment library locally as the hosted site does, run `npm run build:experiments -- --skip-invalid` once, which packs every experiment that validates into `apps/web/public/library/`.

### Authoring assistant (optional)

The Studio works fully without it. To enable it, copy `.env.example` to `.env.local`, fill in the key and a small daily cap, and start the local API server next to the dev server. The dev server forwards `/api` to it.

```bash
cp .env.example .env.local
node scripts/api-dev.mjs        # http://127.0.0.1:5190
```

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Server-side key for the authoring endpoint. Never sent to the browser. |
| `AUTHORING_DAILY_CAP_USD` | Daily spend cap per server instance, in US dollars. |
| `AUTHORING_OFF` | `1` switches the endpoint off. |

### A real instrument

Plug the board in over USB, then start the bridge.

```bash
python -m venv .venv-atech
# Windows: .venv-atech\Scripts\activate    macOS or Linux: source .venv-atech/bin/activate
pip install --pre atech pyserial websockets
python bridge/bridge.py --source serial --port COMx
```

Use your board's port in place of `COMx` (for example `COM4` on Windows or `/dev/ttyACM0` on Linux), or leave `--port` out to use the first Atech board found. The Lab finds the bridge on `ws://127.0.0.1:8787` and labels the data Live physical. Only one program can hold a serial port, so close serial monitors first. `python bridge/bridge.py --simulate` runs the same protocol on labelled synthetic data with no hardware, and the [bridge README](bridge/README.md) covers every option, including recording captures.

## Usage

Run a guided experiment by opening the Library, choosing **How does length set a pendulum's period?** and pressing Open in Lab. Write a prediction, enter the pendulum length, record a trial, and compare the measured period with the model `T = 2π·√(L/g)`. Adding `?demo=1` to a Lab address plays a narrated rehearsal run that drives the same controls a student uses.

Validate experiments from the terminal.

```bash
npm run exp:validate                              # every experiment
npm run exp:validate -- kinematics.constant-speed # one experiment
```

Each finding names its place in the manifest and offers fixes. Here the module registry records the stock firmware's measured rate, which is slower than the experiment needs, so the compiler refuses it and suggests an alternative channel.

```
kinematics.constant-speed  0.1.0  "Is it moving at a constant speed?"
  ERROR      Nearest distance (tof.min_distance) gives 2 Hz in the module description, but "range" needs at least 5 Hz.
             where: apparatus > required measurement 'range'  [SAMPLING_RATE_LOW]
             fix:   Accept Zone distances (8x8) (tof.zones) (15 Hz)
             fix:   Slow the experiment down so 2 Hz is enough, then lower the required rate
  1 error, 0 warnings - readiness: invalid
```

Pack an experiment as a portable archive once it validates.

```bash
npm run exp:pack -- engineering.repeatability-vs-distance
# Packed dist/packages/engineering.repeatability-vs-distance-0.1.0.tgpkg
```

Check a new instrument module description against a recorded capture.

```bash
node --import tsx scripts/conformance.mjs --descriptor registry/modules/distance_sensor.json --capture fixtures/recorded/2026-12-04-distance-min-static.ndjson
```

## Experiments are a team feature

Adding an experiment never requires app code. A teacher or developer scaffolds a folder, edits one YAML file, validates it, and the build publishes it to the library.

```bash
npm run exp:new -- mechanics.ramp-race --title "How fast does a cart leave a ramp?"
npm run exp:validate -- mechanics.ramp-race
```

[docs/experiments.md](docs/experiments.md) is the authoring guide. It walks through every manifest section with the pendulum as the example, and lists the operators, the model grammar, the scene templates, the fixture rules and every diagnostic code. The library currently holds these packages, all at `draft` until they have run on hardware.

| Package | Question |
|---|---|
| `mechanics.pendulum-period` | How does length set a pendulum's period? |
| `mechanics.hidden-length` | Find the hidden length |
| `kinematics.constant-speed` | Is it moving at a constant speed? |
| `engineering.repeatability-vs-distance` | How repeatable is the sensor at different distances? |
| `engineering.repeatability-dark-target` | Does a dark target change the sensor's readings? |
| `optics.sixty-four-pixels` | The 64-pixel lab, what can a depth sensor see? |
| `computing.sampling-and-aliasing` | How slowly can you sample before the data lies? |
| `mechanics.tilt-angle`, `thermal.sensor-cooling`, `environment.classroom-co2` | Untested drafts for modules not yet verified |

## Project structure

```
TOGETHER-Science/
├── apps/web/            React app: one folder per space (lab, studio, library, classroom, kits, ...)
├── packages/
│   ├── protocol/        zod schemas for every shared shape (the single source of truth)
│   ├── units/           dimensional analysis and unit conversion
│   ├── operators/       the vetted analysis operators and the safe expression interpreter
│   ├── compiler/        manifest checks against the instrument, repair suggestions
│   ├── runtime/         adapters, normalization, run manager, run store, analysis execution
│   ├── scene/           scene templates, binding validation, frame resolution (no rendering)
│   ├── library/         package format, .tgpkg pack and unpack, forks, diffs, catalog
│   ├── planner/         experiment coverage and kit planning
│   ├── authoring/       authoring assistant handler with spend cap and rate limits
│   ├── conformance/     module description and capture checks for instrument makers
│   └── discovery/       competing hypotheses and the next most informative trial
├── api/                 serverless functions: author, health
├── bridge/              local Python bridge: board over USB to ws://127.0.0.1:8787
├── firmware/stream-tof/ firmware profile streaming 8x8 distance frames with device time
├── registry/            one ModuleDescriptor JSON per instrument module
├── experiments/         experiment packages, one folder each, plus _template
├── fixtures/recorded/   real captures from a board
├── evidence/            measured rates and firmware build records behind the registry's claims
├── scripts/             experiment CLI, library build, conformance, deploy check, schema generator
├── tests/               end-to-end journeys (Playwright) and cross-package tests
└── docs/                architecture, authoring, adapters, protocol, deployment, partner material
```

## Testing

```bash
npm test                                # unit and cross-package tests (Vitest)
npm run typecheck                       # TypeScript across every package and the app
npm run exp:validate                    # every experiment compiles against the module registry
npx playwright test                     # end-to-end journeys in Chromium (starts the dev server)
python -m unittest discover -s bridge   # bridge tests, inside the Python environment above
```

CI runs install, typecheck, tests, experiment validation and the production build on Node 20 and 22 for every push to `main` and every pull request.

## Deployment

The site deploys to Vercel with no extra configuration, because `vercel.json` sets the install command (`npm ci`), the build (`npm run build`, which packs the library and builds the app), the output directory, security headers and caching. Set the authoring variables in the Vercel project if you want the assistant, or leave them blank and the rest of the site works unchanged. After a deploy, `node scripts/check-deploy.mjs https://<your-site>` verifies the page, the bundle, the library index and the health endpoint. [docs/deploy.md](docs/deploy.md) has the details, including how a hosted page reaches a local bridge.

## Evidence and limitations

The product only claims what it has measured, and says so where the claim is made.

- **Verified hardware.** The distance sensor (VL53L5CX, 8 × 8 zones) is the module verified on a real board. Other modules are described from the vendor's documentation and marked untested in the registry until they are measured.
- **Rates come from recordings.** The stock firmware sends the nearest distance every 500 ms, measured at 2.00 Hz on a recorded session, with the report in `evidence/conformance`. That is too slow for timing experiments such as the pendulum, which is why the `stream-tof` firmware profile streams full 8 × 8 frames with device timestamps. Its 15 Hz rate is the driver's documented setting and is marked as not yet measured.
- **Experiments are drafts.** No package claims hardware-tested status yet. A status is attached to one version with the configuration it ran on, so it is never inherited by forks or new versions.
- **Zone directions are nominal.** Scenes place zone readings using the sensor's documented field of view, labelled as needing calibration until a station is calibrated against a known target.
- **Browsers.** Web Serial needs a Chromium-based browser. A hosted https page reaching a local bridge depends on the browser treating loopback addresses as secure, which Chromium-based browsers and Firefox do.

The Evidence space in the app lists every claim with its method and current status.

## Partner integration

Instrument makers integrate through data rather than code. A new module needs a `ModuleDescriptor` in `registry/modules` (see [docs/adapters.md](docs/adapters.md)), and from then on the compiler, the bridge, the Kits planner and every experiment can use it. Tools in other languages can validate packages, registry files and bridge traffic with the JSON Schemas in [docs/schema](docs/schema), described in [docs/protocol.md](docs/protocol.md). The [partner folder](docs/partner) holds the pilot proposal, the kit bill of materials from published prices, the risk register and the licence status of vendor assets.

## Contributing

Issues and pull requests are welcome. Before opening a pull request, run `npm run typecheck`, `npm test` and `npm run exp:validate`. New experiments go in `experiments/` and follow [docs/experiments.md](docs/experiments.md). Changes to `packages/protocol` are additive only, and after one, regenerate the schemas with `node --import tsx scripts/gen-schema.mjs`.

## License

[MIT](LICENSE). Experiment packages carry their own licence in `provenance.license` (the included packages use CC-BY-4.0).

## Author

shafir-01
