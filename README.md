# TOGETHER Science

**Hands-on science for children aged 9 to 15, in classrooms that have no lab.** A child moves a sensor, pours, speaks, turns a knob or touches the screen, and the screen turns that action into a live, animated picture of the science behind it.

[![CI](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml/badge.svg)](https://github.com/FIXATHON26/TOGETHER-Science/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20+](https://img.shields.io/badge/node-%3E%3D20-339933.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6.svg)

## Demo

**Live app: [together-science-seven.vercel.app](https://together-science-seven.vercel.app)**

## What a child does

The course bundle has five courses and ten experiments. Each experiment has a short goal, such as "Make them snap together" or "Pour a perfect rainbow", and a picture that shows the physical action to try. The child acts on a sensor from the kit, and the stage responds at once. Magnets pull and push as the sensors move, liquids settle into layers as they are poured gently, and breath spreads through a room as a cloud.

Without a kit, the same experiments run on the phone's own sensors (tilt the phone, speak into its microphone) or on touch. A small pill on each stage always shows which source is driving the experiment.

## Courses and experiments

| Course | Experiment | Goal | What the child does | Kit module |
|---|---|---|---|---|
| Forces & Fields | Magnet pull | Make them snap together | Pulls and pushes two sensors apart; a button flips a magnet between attract and repel | `distance_sensor`, `button` |
| Forces & Fields | Bat echo | Find the hidden moth | Moves a hand toward the distance sensor to make the echo come back faster | `distance_sensor` |
| Mixing & Matter | Careful pour | Pour a perfect rainbow | Tilts the sensor like a cup; pour too fast and the liquids splash | `icm40608` |
| Mixing & Matter | Melt the ice | Melt it, then boil it | Warms the temperature sensor with a hand and watches the particles speed up | `aht20` |
| Sound & Waves | See your voice | Reach the stars | Claps, hums or sings; louder makes taller waves, higher makes closer waves | `microphone` |
| Sound & Waves | Mix the light | Match the target colour | Turns the knob to mix red, green and blue light, which the kit's light shows | `rotary_encoder`, `button`, `neopixel` |
| Air & Life | Breath cloud | Keep the room fresh | Breathes on the CO2 sensor and watches the cloud spread | `scd40_air_quality` |
| Air & Life | Thirsty plant | Make it flower | Waters the pot around the soil sensor so the roots can drink | `soil_sensor` |
| Earth & Motion | Shake the city | Keep every tower standing | Shakes the sensor to make the ground move; strong bases stop the sway | `icm40608` |
| Earth & Motion | Roll the marble | Reach the gold cup | Tilts the sensor so the marble rolls down the slope | `icm40608` |

Each course lists its experiments in order. The order and titles come from each experiment's `meta.ts`.

## Features

- **A full-screen stage.** Large type, bright colours and short labels. The experiment fills the screen and the controls stay out of the way.
- **Start with one picture.** Before play, one picture shows what to do, followed by a Start button.
- **A goal and a celebration.** Each experiment names its goal. When the child reaches it, the stage celebrates.
- **A "Why?" card.** After play, an optional card gives one picture and one sentence about the science.
- **A source pill.** It names the source driving the experiment: **Kit sensor**, **Your phone** or **Touch**. The child can tap it to choose another source.
- **Works on a phone.** Touch drives every experiment, and the phone's own motion sensors and microphone can drive them too.
- **Offline once loaded.** The app registers a service worker, so a loaded course keeps working without a connection.
- **English and Swedish** interface text.

## How the app is organised

| Route | Screen |
|---|---|
| `/` | Home. A live animated experiment and one tile for each course. |
| `/course/:courseId` | A course. One card per experiment, each with a looping preview and the kit modules it needs. |
| `/play/:experimentId` | The Experiment Player: the full-screen stage, the goal, the source pill, pause and restart, and the celebration with the next experiment. |

Teacher tools live behind the **For teachers** link: Library (`/library`), Lab (`/lab`), Studio (`/studio`), Classroom (`/classroom`), Kits (`/kits`), Evidence (`/evidence`), Atlas (`/atlas`), Compare (`/compare`), Sandbox (`/sandbox`), Equations (`/equations`) and setup cards (`/setup/:experimentId`). They work on the lesson packages in `experiments/`, described in [docs/experiments.md](docs/experiments.md).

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

- **Kit.** Samples arrive from the bridge at `ws://127.0.0.1:8787`. The source is `kit` only while real samples keep arriving.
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
│   └── lab/, studio/, library/, classroom/, kits/, atlas/, compare/, evidence/, virtual/, equations/, print/
│                       teacher tools behind "For teachers"
├── bridge/             bridge.py, the kit bridge, and its tests
├── registry/modules/   one JSON descriptor per kit module
├── packages/           shared TypeScript packages: protocol, runtime, compiler, library and more
├── experiments/        lesson packages for the teacher tools
├── tests/e2e/          Playwright journeys, including the course bundle
├── scripts/            lesson CLI, library build and deploy check
└── docs/               architecture, deployment, and teacher and partner guides
```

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

## Teachers

The For teachers tools use the lesson packages in `experiments/`. [docs/experiments.md](docs/experiments.md) is the guide to writing one, and [docs/teacher/first-lesson.md](docs/teacher/first-lesson.md) is a first classroom lesson.

## Contributing

Issues and pull requests are welcome. Before opening a pull request, run `npm run typecheck`, `npm test`, `npm run exp:validate` and `npm run build`. New course experiments go in `apps/web/src/experiences/`, and new lesson packages go in `experiments/` and follow [docs/experiments.md](docs/experiments.md). Changes to `packages/protocol` are additive only; after one, regenerate the schemas with `node --import tsx scripts/gen-schema.mjs`.

## License

[MIT](LICENSE). Lesson packages carry their own licence in `provenance.license`; the included lessons use CC-BY-4.0.

## Author

shafir-01
