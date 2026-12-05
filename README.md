# TOGETHER Science

**A lab platform for hands-on science.** Browse community labs, talk to a Creator to make your own, and drive every lab with a real sensor, your phone or your finger.

[![CI](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml/badge.svg)](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20+](https://img.shields.io/badge/node-%3E%3D20-339933.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6.svg)

## Demo

**Live app: [together-science-seven.vercel.app](https://together-science-seven.vercel.app)**

## What it is

- **Community labs.** A gallery of labs you can search, filter by topic or sensor, sort and star. Labs committed to [`labs/`](labs) appear as Featured.
- **A Creator you talk to.** Describe a lab by voice or text, watch it appear, refine it by talking, then save it and publish it to the community.
- **A starter pack.** A set of ready-made experiments (magnets, pouring, sound, air, earthquakes and more) for a first session.
- **Real sensors, phone or touch.** Every lab is driven by a kit sensor when one is connected, by the phone's own motion sensors and microphone otherwise, or by touch. A source pill always shows which one is active.
- **Runs on a phone.** Labs are built for touch at 390 px wide and run smoothly on ordinary phones.

Each lab is a small JSON description (a LabSpec) run by one generic engine, so labs are easy to write, review and share.

## Make a lab

| Way | How |
|---|---|
| In the app | Open `/create`, talk or type, refine, save, publish. |
| As a developer or coding agent | `npm run lab:new -- <id> "<title>"`, edit `labs/<id>.json`, `npm run lab:validate`, commit. |
| API | `POST /api/create-lab` (NDJSON stream). |

Full guide: [docs/CREATING_LABS.md](docs/CREATING_LABS.md). Adding a sensor: [docs/SENSORS.md](docs/SENSORS.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Rules for coding agents: [AGENTS.md](AGENTS.md).

## Routes

| Route | Screen |
|---|---|
| `/` | Home: featured labs and the starter pack. |
| `/community` | The lab gallery with search, filters and stars. |
| `/create` | The Creator. |
| `/lab/:labId` | Run a lab. |
| `/play/:experimentId` | Run a starter-pack experiment. |

## Inputs

Each experiment reads its physical quantity with `useProp(kind, options)` from `apps/web/src/props/`. The hook picks the best source available: the kit, then the phone, then touch.

```tsx
import { useProp, useLed, SourcePill } from '../../props';

const tilt = useProp('tilt');
// tilt.value, tilt.normalized (0 to 1), tilt.source ('kit' | 'phone' | 'touch'), tilt.ready
// tilt.requestPhone() asks for the phone's motion or microphone, and tilt.setTouch(v) feeds touch.

const led = useLed();          // led.supported, led.setColor(r, g, b), led.off()
<SourcePill kind="tilt" />     // shows the current source and lets the child change it
```

The kinds are `distance`, `tilt`, `pourRate`, `shake`, `sound`, `pitch`, `temperature`, `co2`, `moisture`, `knob` and `button`. Values are smoothed, so they settle when the kit is still and follow quickly when it moves.

- **Kit.** Samples arrive from the bridge at `ws://127.0.0.1:8787` once the user presses Connect kit, or on their own when the app runs on localhost and the bridge is up. The source is `kit` only while real samples keep arriving.
- **Phone.** Tilt-based kinds use the device orientation and motion sensors. Sound uses the microphone. Browsers that need a permission, such as iOS for motion, show a tap before the request.
- **Touch.** Dragging on the stage sets the value, so every experiment can be played with no hardware.

`useLed()` sends a colour to the kit's light module when the bridge is connected and the station has a light module. Otherwise it does nothing and reports `supported` as false.

## Adding an experiment

An experiment is one folder under `apps/web/src/experiences/`. The registry finds it automatically, so no other file needs to change. The course page, the player and the end-to-end tests pick it up from the folder.

```
apps/web/src/experiences/my-experiment/
├── meta.ts         course, order, title (2 to 5 words), goal (6 words or fewer), needs, why
├── entry.ts        exports `entry`: the meta, a lazy Experience and the Card
├── Experience.tsx  the full stage; takes { running, onGoal }
├── Card.tsx        a looping mini version for the course page; pauses when not playing
├── model.ts        the pure rules: physics, timing, scoring
└── model.test.ts   Vitest tests for model.ts
```

`meta.ts` for a new experiment looks like this:

```ts
import type { ExperienceMeta } from '../registry';

export const meta: ExperienceMeta = {
  id: 'my-experiment',
  course: 'forces-fields',          // one of the five course ids in registry.ts
  order: 3,
  title: 'My experiment',
  goal: 'Reach the top',
  needs: ['distance_sensor'],       // kit module ids from registry/modules
  why: { sentence: 'One sentence about the science.' },
};
```

Folders that start with an underscore (`_forces`, `_sound`, `_air`) hold helpers shared by several experiments. They have no `entry.ts`, so the registry skips them.

## Kit modules

The kit's modules are described by one JSON file each in `registry/modules/`. The experiments name them in `needs`.

| Module id | What it reports | Used by |
|---|---|---|
| `distance_sensor` | Distance to the nearest object (`tof.min_distance`), and an 8 by 8 depth grid (`tof.zones`) | Magnet pull, Bat echo |
| `icm40608` | Tilt, pitch, roll, orientation, shake, acceleration and gyro readings | Careful pour, Shake the city, Roll the marble |
| `microphone` | Sound level (`mic.level`) and samples | See your voice |
| `aht20` | Temperature and humidity | Melt the ice |
| `scd40_air_quality` | CO2 in ppm, with temperature and humidity | Breath cloud |
| `soil_sensor` | Soil moisture (`soil.moisture`) and the raw reading | Thirsty plant |
| `rotary_encoder` | Knob position and press | Mix the light |
| `button` | Button press | Magnet pull, Mix the light |
| `neopixel` | Light output: the whole light module takes one colour | Mix the light |

## Bridge

`bridge/bridge.py` reads the kit's board over USB serial, turns each packet into samples using the module descriptors, and serves them to the app on `ws://127.0.0.1:8787`. It listens on 127.0.0.1 only and accepts requests from the app's own origins, such as `http://localhost:5180`.

```bash
python -m venv .venv-atech
# Windows: .venv-atech\Scripts\activate    macOS or Linux: source .venv-atech/bin/activate
pip install --pre -r bridge/requirements.txt
python bridge/bridge.py --port COM5    # your board's port, or leave --port out to use the first board found
```

Without a board, run the same protocol on synthetic data:

```bash
python bridge/bridge.py --simulate
```

`--simulate` streams labelled synthetic values for every channel the course uses: a hand-like distance, a slow tilt, microphone claps, a warming temperature, breaths of CO2, soil moisture, the knob and the button. In simulate and replay mode the sources are read-only, so colour commands are answered with a note and the light stays as it is.

**Colour command.** The app sends a JSON message to set the kit's light:

```json
{"type": "led", "r": 0, "g": 128, "b": 255}
```

Each channel is an integer from 0 to 255. The light module takes one colour for every pixel. The bridge sends at most 20 colour changes a second across all clients and always ends on the newest colour.

Run `python bridge/bridge.py --help` for every option, including recording captures and replay. The [bridge README](bridge/README.md) covers the full protocol.

## Getting started

### Prerequisites

- Node.js 20 or newer. CI runs 20 and 22.
- Python 3.12 only if you use the kit bridge.
- Desktop Chrome or Edge for direct kit access through Web Serial. Other browsers reach the kit through the bridge.

### Install and run

```bash
git clone https://github.com/FIXATHON26/TOGETHER-Science.git
cd TOGETHER-Science
npm ci
npm run dev
```

Open http://localhost:5180. The course bundle needs no configuration. It works with no kit, using touch, the phone's sensors, or both.

## Testing

```bash
npm run typecheck                       # TypeScript across every package and the app
npm test                                # Vitest: experiment models, props, packages and referee tests
npm run exp:validate                    # every lesson package in experiments/ compiles against the module registry
npm run build                           # builds the lesson library and the production app
npx playwright install chromium         # once, to get the browser for end-to-end tests
npx playwright test                     # every end-to-end journey; starts the dev server on port 5180
npx playwright test tests/e2e/20-course-bundle.spec.ts   # the course bundle alone
python -m unittest discover -s bridge   # bridge tests, inside the Python environment above
```

`20-course-bundle.spec.ts` plays every experiment on a desktop viewport (1440 by 900) and on a phone (390 by 844, touch). Each one must open its intro, start, animate, stay inside the viewport, log no console errors and return to its course. The spec also checks that every course page links to every experiment folder. Screenshots go to `E2E_SHOTS_DIR` when it is set.

CI runs install, typecheck, tests, lesson validation and the production build on Node 20 and 22 for every push to `main` and every pull request.

## Project structure

```
TOGETHER-Science/
├── apps/web/src/
│   ├── shell/          the frame, Home and the route table
│   ├── course/         course pages, experiment cards and the course catalog
│   ├── player/         the Experiment Player
│   ├── experiences/    one folder per experiment; registry.ts lists them
│   ├── props/          the input layer: useProp, useLed, SourcePill, kit, phone and touch sources
│   ├── sims/kit/       shared drawing helpers for the stages
│   ├── design/         shared buttons, layout and kit icons
│   ├── offline/        service worker registration
│   ├── i18n/           English and Swedish text
│   └── creator/        Creator, community gallery and lab player
├── bridge/             bridge.py, the kit bridge, and its tests
├── registry/modules/   one JSON descriptor per kit module
├── packages/           shared TypeScript packages: protocol, runtime, compiler, library and more
├── labs/               one LabSpec JSON per file; shown as Featured labs
├── experiments/        lesson packages and their tooling
├── tests/e2e/          Playwright journeys, including the course bundle
├── scripts/            lesson CLI, library build and deploy check
└── docs/               lab, sensor and deployment guides; legacy/ holds retired-version docs
```

## Repository map

**Current** (routed in `apps/web/src/shell/App.tsx` or reached from it):

- `apps/web/src/`: `shell`, `creator` (Labs gallery `/community`, Creator `/create`, lab player `/lab/:id`), `player` and `course` (starter pack `/play/:id`), `experiences`, `props` (inputs), `sims/kit`, `state`, `design`, `i18n`, `offline`
- `packages/`: `labspec`, `labgen`, plus `protocol`, `runtime`, `library`, `compiler`, `operators`, `units`, `scene`, which current code imports (directly or through each other)
- `labs/*.json`, `api/create-lab.ts` (and `api/health.ts`), `bridge/` (sensor bridge), `registry/modules`

**Retired** (not routed, kept for reference; each folder holds a `RETIRED.md`):

- `apps/web/src/`: `atlas`, `classroom`, `compare`, `equations`, `evidence`, `kits`, `lab`, `library`, `print`, `studio`, `virtual`, `discovery`, `scene` (`lab/adapters.ts` and `library/data/manifests.ts` are still imported by current code and must keep working)
- `packages/`: `planner`, `discovery`, `conformance`, `authoring`
- `api/author.ts`
- `docs/legacy/`: documents that describe the retired version

Rule: new features go only into the current folders. Current code must not import from retired folders, and nothing new may start depending on them.

## Architecture

```mermaid
flowchart LR
  kit["Kit sensor modules"] -->|USB| bridge["bridge.py<br/>ws://127.0.0.1:8787"]
  bridge --> kitSrc["kit source"]
  phone["Phone motion sensors<br/>and microphone"] --> phoneSrc["phone source"]
  stage["Touch on the stage"] --> touchSrc["touch source"]
  kitSrc --> prop["useProp(kind)<br/>smoothing, best source"]
  phoneSrc --> prop
  touchSrc --> prop
  prop --> exp["Experience.tsx<br/>canvas stage"]
  exp -->|onGoal| done["Celebration and Why card"]
  prop -->|"led.setColor"| bridge
```

Each experiment is a small program. Its `model.ts` holds the rules that do not depend on the screen, so they can be tested alone. `Experience.tsx` runs the stage and draws it on a canvas. It reads its inputs through `useProp` and reports the goal through `onGoal`. The Player wraps the stage with the start picture, the goal, the source pill and the closing screens.

## Deployment

The site deploys to Vercel. `vercel.json` sets the install and build commands, the output folder, security headers and caching, so a push needs no extra settings. After a deploy, check the page, bundle, library index and health endpoint:

```bash
node scripts/check-deploy.mjs https://together-science-seven.vercel.app
```

[docs/deploy.md](docs/deploy.md) has the details.

## Known limits

- Direct kit access runs in desktop Chrome or Edge. Other browsers need the bridge.
- The kit's light changes at most 20 times a second, and it does nothing in simulate or replay mode.
- Phone motion and microphone access need the child's permission, and some browsers ask for a tap first.
- Without a kit, the phone and touch sources stand in for the sensors, and the source pill shows which one is active.

## Contributing

Issues and pull requests are welcome. Before opening a pull request, run `npm run typecheck`, `npm test`, `npm run lab:validate` and `npm run build`. See [CONTRIBUTING.md](CONTRIBUTING.md). New labs go in `labs/`; new starter-pack experiments go in `apps/web/src/experiences/`, and new lesson packages go in `experiments/` and follow [docs/legacy/experiments.md](docs/legacy/experiments.md). Changes to `packages/protocol` are additive only; after one, regenerate the schemas with `node --import tsx scripts/gen-schema.mjs`.

## License

[MIT](LICENSE). Lesson packages carry their own licence in `provenance.license`; the included lessons use CC-BY-4.0.

## Author

shafir-01
