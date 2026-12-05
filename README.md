# TOGETHER Science

**Turn one reusable instrument into many executable science lessons.** A student predicts, moves a real object, watches the measurement drive a live 3D scene, and compares the evidence with theory. A teacher writes a new experiment without code, a compiler checks it against the instrument actually on the desk, and the result is a portable package that runs the same way in any classroom.

[![CI](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml/badge.svg)](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20+](https://img.shields.io/badge/node-%3E%3D20-339933.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6.svg)

## Demo

**Live app: [together-science-seven.vercel.app](https://together-science-seven.vercel.app)**

![TOGETHER Science home: a live depth-sensor lattice and the first steps of an experiment](docs/media/home.png)

The hosted app runs every lesson on labelled recorded or rehearsal data, so it works on any device without hardware. Connecting a real instrument needs a desktop browser next to the board (see [A real instrument](#a-real-instrument)). A 40-second walkthrough of a rehearsal run is in [docs/media/rehearsal-run.mp4](docs/media/rehearsal-run.mp4).

## Features

- **Real measurements, honestly labelled.** Every value on screen is marked **measured**, **derived**, **predicted** or **illustrative**, in words and line style rather than colour alone. Practice data is always labelled Rehearsal, and gaps in a recording stay gaps.
- **A guided Lab.** Question, prediction, conditions, recording and result on one screen, with the phenomenon as a 3D scene driven by the sensor, plots, a comparison against the model and a notebook that exports JSON and CSV.
- **Experiments that check themselves.** The Studio edits an experiment as blocks and recompiles on every change. The compiler checks units, sampling rates, calibration and whether each variable can actually be observed with the connected instrument, and when something is impossible it says where and offers a fix.
- **Portable lessons.** An experiment packs into a `.tgpkg` file with checksums. Another teacher drops it onto their Library and it runs on the same runtime, offline, with no code inside the package.
- **Forks with lineage.** Adapting a lesson keeps a link to its parent and a semantic diff of what changed. A fork never inherits a hardware-tested badge.
- **Kit planning.** Start from the modules a school owns, see which lessons they make runnable, and which single module would unlock the most. Unknown prices stay unknown.
- **Classroom tools.** Several groups, made-up group names, station rotation and a projector view, with everything stored on the device.
- **Tools around each lesson.** Compare checks two independent runs against their combined uncertainty, live equations show the model with its measured inputs, setup cards print, a hypothesis arena lets students commit competing ideas before measuring, Atlas maps curriculum goals to lessons and instruments, and Sandbox is a labelled virtual bench for rehearsing without hardware.
- **Built for every screen.** A dedicated phone layout, keyboard operation throughout, and English and Swedish.

## Tech stack

- **TypeScript** throughout, as npm workspaces of small packages under `packages/`.
- **React 18** and **Vite 5** for the web app, **three.js** with **React Three Fiber** for scenes, **uPlot** for plots, **zustand** for state.
- **zod** for the shared protocol, with generated **JSON Schema** in `docs/schema`. **YAML** manifests, **fflate** archives, **IndexedDB** run storage, a service worker for offline use.
- **Python** (3.10 or newer) for the local bridge, with **pyserial**, **websockets** and the Atech SDK (`atech`).
- **Vitest** and **Playwright** for tests, **GitHub Actions** for CI, **Vercel** for hosting.

## Getting started

### Prerequisites

- Node.js 20 or newer (CI runs 20 and 22).
- For a real instrument: an Atech board with the Distance Sensor module, a USB-C data cable, and either desktop Chrome or Edge, or Python 3.10+ for the bridge.

### Install and run

```bash
git clone https://github.com/FIXATHON26/TOGETHER-Science.git
cd TOGETHER-Science
npm ci
npm run build:experiments -- --skip-invalid
npm run dev
```

Open http://localhost:5180. The `build:experiments` step packs every valid experiment into the local library, as the hosted site does. Without an instrument the app runs on labelled rehearsal data, which is enough to try every space.

### Configuration

Everything is optional. The Studio has an authoring assistant that drafts an experiment from a description and always recompiles its proposal before showing it as a diff. Without a key the assistant reports itself unavailable and the rest of the app is unchanged.

```bash
cp .env.example .env.local
node scripts/api-dev.mjs        # local API on http://127.0.0.1:5190; the dev server forwards /api to it
```

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Server-side key for the authoring endpoint. Never sent to the browser. |
| `AUTHORING_DAILY_CAP_USD` | Daily spend cap per server instance, in US dollars. |
| `AUTHORING_OFF` | `1` switches the endpoint off. |

[.env.example](.env.example) lists the optional tuning variables.

### A real instrument

In desktop Chrome or Edge, open a lesson in the Lab, choose **USB serial** and pick the board. Atech documents Web Serial as desktop Chromium only, so in other browsers run the local bridge on the computer the board is plugged into.

```bash
python -m venv .venv-atech
# Windows: .venv-atech\Scripts\activate    macOS or Linux: source .venv-atech/bin/activate
pip install --pre -r bridge/requirements.txt
python bridge/bridge.py --port COM4        # your board's port, or leave --port out to use the first Atech board found
```

Then choose **Local bridge** in the Lab. The bridge listens on `ws://127.0.0.1:8787` only. Only one program can hold a serial port, so close serial monitors first. `python bridge/bridge.py --simulate` serves the same protocol on labelled synthetic data. The [bridge README](bridge/README.md) covers every option, including recording captures.

## Usage

**Run a lesson.** In the Library, open **How repeatable is the sensor at different distances?** in the Lab. Commit a prediction, enter the ruler distance, record a trial, and compare the trial medians with the ruler. The full classroom version, with setup, timings and failure recovery, is in [docs/teacher/first-lesson.md](docs/teacher/first-lesson.md).

**Validate experiments** from the terminal. Each finding names its place in the manifest and offers fixes.

```bash
npm run exp:validate                              # every experiment
npm run exp:validate -- kinematics.constant-speed # one experiment
```

Here the measured stock rate of the sensor is slower than the experiment needs, so the compiler says so and offers two ways forward.

```
kinematics.constant-speed  0.1.0  "Is it moving at a constant speed?"
  NEEDS TEST Needs a faster firmware profile: "range" requires 5 Hz, but Nearest distance (tof.min_distance) gives 2 Hz on its measured stock configuration. A station test will confirm the real rate.
             where: apparatus > required measurement 'range'  [SAMPLING_RATE_LOW]
             fix:   Run it on a station with streaming firmware and check the measured rate
             fix:   Run it as a labelled rehearsal until then
```

**Create and pack an experiment.** Adding a lesson never requires app code.

```bash
npm run exp:new -- mechanics.ramp-race --title "How fast does a cart leave a ramp?"
npm run exp:validate -- mechanics.ramp-race
npm run exp:pack -- engineering.repeatability-vs-distance
# Packed dist/packages/engineering.repeatability-vs-distance-0.1.0.tgpkg
```

**Check an instrument module** against a recorded capture.

```bash
node --import tsx scripts/conformance.mjs --descriptor registry/modules/distance_sensor.json --capture fixtures/recorded/2026-12-04-distance-min-static.ndjson
```

The library ships with these lessons, all at `draft` until they have run on hardware.

| Package | Question |
|---|---|
| `engineering.repeatability-vs-distance` | How repeatable is the sensor at different distances? |
| `engineering.repeatability-dark-target` | Does a dark target change the sensor's readings? |
| `optics.sixty-four-pixels` | The 64-pixel lab: what can a depth sensor see? |
| `mechanics.pendulum-period` | How does length set a pendulum's period? |
| `mechanics.hidden-length` | Find the hidden length |
| `kinematics.constant-speed` | Is it moving at a constant speed? |
| `computing.sampling-and-aliasing` | How slowly can you sample before the data lies? |
| `mechanics.tilt-angle`, `thermal.sensor-cooling`, `environment.classroom-co2` | Drafts for modules not yet verified on a board |

## Project structure

```
TOGETHER-Science/
├── apps/web/            React app, one folder per space (lab, studio, library, classroom, kits, ...)
├── packages/
│   ├── protocol/        zod schemas for every shared shape, the single source of truth
│   ├── units/           dimensional analysis and unit conversion
│   ├── operators/       vetted analysis operators and the safe expression interpreter
│   ├── compiler/        checks a manifest against the instrument and suggests repairs
│   ├── runtime/         adapters, normalization, run manager, run store, analysis
│   ├── scene/           scene templates, binding validation, zone projection
│   ├── library/         .tgpkg pack and unpack, forks, diffs, catalog
│   ├── planner/         lesson coverage and kit planning
│   ├── discovery/       competing hypotheses and the next most informative trial
│   ├── conformance/     module description and capture checks
│   └── authoring/       authoring endpoint with spend cap and rate limits
├── api/                 serverless functions: author, health
├── bridge/              local Python bridge, board over USB to ws://127.0.0.1:8787
├── firmware/stream-tof/ firmware profile streaming 8x8 frames with device time
├── registry/modules/    one ModuleDescriptor JSON per instrument module
├── experiments/         lesson packages, one folder each, plus _template
├── fixtures/recorded/   real captures from a board
├── evidence/            measured rates, conformance reports and the claims table
├── scripts/             experiment CLI, library build, conformance, deploy check
├── tests/               end-to-end journeys and the independent referee suite
└── docs/                architecture, authoring, teacher and partner guides
```

## Architecture

```mermaid
flowchart LR
  board["Atech board<br/>+ Distance Sensor"] -->|"USB serial"| bridge["Local bridge<br/>127.0.0.1:8787"]
  board -->|"Web Serial"| runtime
  bridge --> runtime["Runtime<br/>normalize, record, analyse"]
  fixtures["Recorded or rehearsal<br/>data, labelled"] --> runtime
  manifest["experiment.yaml"] --> compiler["Compiler<br/>checks against the instrument"]
  registry["Module registry"] --> compiler
  compiler -->|"plan"| runtime
  runtime --> scene["3D scene, plots,<br/>model comparison"]
  runtime --> runs["Run records<br/>append-only"]
  manifest --> package[".tgpkg package"] -->|"install anywhere"| compiler
```

An experiment is a YAML manifest. It declares the question, the instrument channels it needs and at what rate, its variables, an analysis graph of named operators, a model in a safe expression language, and how the scene and plots bind to data. Before a run, the compiler resolves each requirement to a channel on the connected station and checks units, rates, calibration and observability, then marks the lesson ready, rehearsal-only, or in need of a fix.

During a run, samples arrive from Web Serial, the bridge or a labelled fixture. The runtime normalizes them, appends them to the run record and executes the analysis. Operators refuse rather than guess, so too few readings or uneven sampling produce a clear refusal instead of a number. Each module is described by data in `registry/modules`, so a new module needs a descriptor rather than an app change. The full picture is in [docs/architecture.md](docs/architecture.md).

## Testing

```bash
npm run typecheck                       # TypeScript across every package and the app
npm test                                # unit, cross-package and referee tests (Vitest)
npm run exp:validate                    # every lesson compiles against the module registry
npm run build                           # packs the library and builds the production app
npx playwright test                     # end-to-end journeys (uses the dev server on port 5180)
python -m unittest discover -s bridge   # bridge tests, inside the Python environment above
```

CI runs install, typecheck, tests, lesson validation and the production build on Node 20 and 22 for every push to `main` and every pull request.

## Deployment

The site deploys to Vercel with no extra configuration: `vercel.json` sets the install and build commands, the output directory, security headers and caching. Leave the authoring variables blank and the rest of the site works unchanged. After a deploy, verify the page, bundle, library index and health endpoint.

```bash
node scripts/check-deploy.mjs https://together-science-seven.vercel.app
```

[docs/deploy.md](docs/deploy.md) has the details, including how a hosted page reaches a local bridge. Partners hosting their own copy can follow [docs/partner/extension-guide.md](docs/partner/extension-guide.md).

## Roadmap and limitations

The product claims only what it has measured, and says so where the claim is made. The Evidence space lists every claim with its method and status.

- **Physical validation comes next.** The instrument connection, the stock rate and the recorded captures are real. No lesson has yet completed a full measured run with independent ruler references, so every package stays at `draft` and every result in the hosted app is recorded or rehearsal data.
- **Rates come from recordings.** The stock firmware sends the nearest distance at 2.00 Hz, measured on a recorded session ([report](evidence/conformance/2026-12-04-distance-min-static.json)). That suits the repeatability lesson and is too slow for timing lessons such as the pendulum.
- **The 64-pixel lab waits for its firmware.** The `stream-tof` profile streams all 64 zones with device timestamps. It builds and validates, and its 15 Hz is the driver setting until it is measured on a board.
- **One verified module.** The Distance Sensor is verified on a real board. Other modules are described from vendor documentation and marked untested.
- **Live measurement needs a computer.** Web Serial runs in desktop Chromium browsers, and the bridge serves other desktop browsers. Phones open lessons, recorded runs and rehearsals.
- **Zone directions are nominal.** Scenes place zone readings using the documented field of view until a station is calibrated against a known target.

## Teachers and partners

- [docs/teacher/first-lesson.md](docs/teacher/first-lesson.md): a classroom-ready first lesson.
- [docs/experiments.md](docs/experiments.md): the authoring guide for every manifest section, operator and diagnostic.
- [docs/partner/proposal.md](docs/partner/proposal.md): a proposed classroom pilot.
- [docs/partner/extension-guide.md](docs/partner/extension-guide.md): adding modules and lessons, hosting, security and licensing.
- [docs/partner/kit-bom.md](docs/partner/kit-bom.md) and [docs/partner/risk-register.md](docs/partner/risk-register.md): equipment from published prices, and known risks.

## Contributing

Issues and pull requests are welcome. Before opening a pull request, run `npm run typecheck`, `npm test`, `npm run exp:validate` and `npm run build`. New lessons go in `experiments/` and follow [docs/experiments.md](docs/experiments.md). Changes to `packages/protocol` are additive only; after one, regenerate the schemas with `node --import tsx scripts/gen-schema.mjs`.

## License

[MIT](LICENSE). Lesson packages carry their own licence in `provenance.license`; the included lessons use CC-BY-4.0.

## Author

shafir-01
