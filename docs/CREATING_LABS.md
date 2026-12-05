# Creating labs

A lab is one JSON file (a **LabSpec**) that a generic engine runs. A lab never contains code: a physical input feeds named variables, and a small scene and a few readouts are bound to them. There are three ways to make one.

## 1. In the app (everyone)

1. Open **Create** (`/create`).
2. Type or speak what you want to explore, for example "how the length of a pendulum changes its swing". Speech is in English (the browser's own speech recognition, en-US). Tap the microphone, speak (pauses are fine), and tap it again to stop: what was heard appears in the box as you speak and stays there for you to correct, then you send it with Enter or the send button. Nothing is sent on its own.
3. Nothing is built yet. You talk it through with the lab assistant: each thing you say gets a short reply in English, read aloud with an English voice (the speaker button mutes it; it stops as soon as you start talking). It asks what it needs to know (what the students measure, what the board should show) until the setup is clear.
4. Under the conversation the creator shows how to **install the modules on the board**: which Atech module goes in which port of the chosen board (14-port unless the assistant or you pick another), with USB-C and Restart marked, and the **parts** list (every module, what it is for, how many). The board picker moves the modules to another board without asking the assistant again; if the parts do not fit, the creator says why and offers the smallest board that does.
5. Press **Open the lab**. The lab is built from the agreed plan (its input is what the planned sensor measures), saved on this device and opened in the lab player.
6. Change the lab on its page by voice or text, as before ("make the ball bigger", "add a gravity slider"). Save it, and publish it to the community when you are happy with it (see [Publishing to the community](#publishing-to-the-community)).

Planning and building both need the lab assistant on the server. Without it the creator says so and offers the ready-made labs; it never invents a plan.

## 2. As a developer or coding agent: a file in `labs/`

```bash
npm run lab:new -- my-lab-id "My lab title"   # writes labs/my-lab-id.json from a valid template
# edit labs/my-lab-id.json
npm run lab:validate                          # must print "ok" for every file
git add labs/my-lab-id.json && git commit -m "feat(labs): add my-lab-id"
```

Rules:

- One LabSpec per file, at the repository root in `labs/`.
- The filename must equal the spec `id` (`labs/<id>.json`). Ids are unique and URL-safe: lowercase letters, digits, hyphens.
- `npm run lab:validate` checks every file with the same validator the app uses, and exits with an error on any problem.
- Committed labs appear in **Community** as **Featured**, with no other registration step.

Reference labs to copy from: [`labs/pendulum-length-and-period.json`](../labs/pendulum-length-and-period.json), [`labs/standing-wave-on-a-string.json`](../labs/standing-wave-on-a-string.json), [`labs/light-and-photosynthesis.json`](../labs/light-and-photosynthesis.json).

## 3. API: `POST /api/create-lab`

```bash
curl -N -X POST http://localhost:8787/api/create-lab \
  -H 'content-type: application/json' \
  -d '{"prompt":"a lab about how a lens focuses light"}'
```

Body: `{ "prompt": string, "refine"?: LabSpec, "plan"?: Plan }`. Pass `refine` with an existing spec to change it instead of starting over. Pass `plan` (the agreed plan, below) with a new lab: its goal, modules and ports go into the build prompt, and the lab's `input.kind` must be what one of the planned sensors measures (a lab that does not match goes through the repair round). `GET /api/create-lab` returns `{available, reason?, model, search}`.

### Planning conversation: `"mode": "plan"`

```bash
curl -N -X POST http://localhost:5190/api/create-lab \
  -H 'content-type: application/json' \
  -d '{"prompt":"students move a hand to the sensor and the speaker plays higher notes","mode":"plan"}'
```

Body: `{ "prompt": string, "mode": "plan", "history"?: [{"role": "teacher" | "assistant", "text": string}], "plan"?: Plan }`. `prompt` is what the teacher just said, `history` the conversation before it and `plan` the plan so far. One model call per turn with the same model, effort, speed and per-request dollar cap as the lab generator, counted against the same per-IP rate limit and daily call budget; an answer that fails the checks gets one repair call. The stream ends with `{"type":"done","reply":string,"plan":Plan,"ports":PortsResult}`: `reply` is what the assistant says (one to three English sentences, read aloud by the browser's speech synthesis with an en-US voice, else another English one).

```ts
Plan = {
  title: string; goal: string;
  board?: '14port' | '10port' | '8port' | '4port';          // absent: 14port
  parts: { module: string /* an Atech module id */; purpose: string }[]; // one entry per physical module
  stage?: {                                                   // what the experiment looks like in the classroom
    module?: string;                                          // the part it senses with; absent: the board's middle
    board: 'flat' | 'upright' | 'held' | 'hanging';           // face up, on edge facing sideways, in a hand, on a string
    motion: 'still' | 'approach' | 'bring' | 'tilt' | 'turn' | 'swing';
    amount: number;                                           // cm for approach/bring, degrees each way for the turns
    props: { prop: string /* a stage prop id */; size: number /* cm */; distance: number /* cm from the module */ }[];
  };
}
```

The stage comes from the same model call as the rest of the plan (no extra call; the model writes `board: ""` while the setup is unclear, which reads as no stage). Props come from a fixed library in `plan/stage.ts`: `wall`, `book`, `hand`, `box`, `ball`, `cup`, `lamp` stand or are held in front of the module at `distance`; `table` carries the board, `string` holds a hanging board up, `ruler` lies along the module's line; `flask` and `candle` are only drawn by the app (`real: false`). Each prop has one size with the range a real one has (a book 15-35 cm tall). The checks reject unknown props and modules, a stage module the plan does not use, a prop listed twice, a hanging board without the string (or a string without one), a swing that does not hang and an approach or bring with nothing in front of the module; those errors go through the same repair round. Sizes are clamped to the prop's range, distances to zero or more, `amount` to the motion's own bound (a quarter turn for tilt and swing, half a turn for turn, the target's distance for approach and bring). Approach and bring go to the nearest prop in front of the module. The model never gives coordinates: `apps/web/src/creator/stagePose.ts` places everything from the board layout and the port assignment (millimetres; an upright or hanging board faces +x, a flat or held one faces up; a standing prop over an upward-looking sensor stands beside the board, never on it; a prop that would overlap a nearer one steps behind it), and `StageDrawing.tsx` draws it from the side in the planning view: the sensing module marked in its role colour, the distance sensor's beam to what it measures with the distance, the motion as a faint copy at its far end with an arrow and a CSS animation that stops under reduced motion (a swing keeps its pendulum period), a riding flask's liquid kept level. What the children really have is solid; what only the app draws is dashed and tagged. The same stage is written out in words beneath it.

The server checks every answer (`packages/labgen/src/plan/plan.ts`, zod): a non-empty reply, known module ids, no more parts than the largest board has ports, and the stage (above). Ports are never chosen by the model: `assignPorts(board, parts)` (`plan/ports.ts`) places 2-port modules on adjacent pairs with a backtracking search, then 1-port modules in the free ports, and returns `{ok:true, placements, free}` or `{ok:false, why:{kind:'ports'|'pairs', needed, available}, fits?}` where `fits` is the smallest board that holds the parts. Module and board data (`plan/atech.ts`) are copied from the Atech SDK (`atech list-modules`, `atech/catalog/data/boards/*.yaml`); the web app imports the same files as `@together/labgen/plan`.

The response is an NDJSON stream, one JSON event per line:

| Event | Meaning |
|---|---|
| `{"type":"status","text":"..."}` | Progress message ("Designing the lab"). |
| `{"type":"partial","spec":LabSpec}` | A valid spec so far, for live preview. |
| `{"type":"done","spec":LabSpec,"sources":[{"title","url"}]}` | The final, validated spec. |
| `{"type":"error","error":"...","message":"..."}` | Failure. |

Add `?stream=0` for a single JSON response instead of a stream. Checks that need no network (method, content type, body, rate, budget) answer with plain JSON and an HTTP status before the stream starts. Locally the endpoint is served by `scripts/api-dev.mjs`; the implementation is in `packages/labgen/src`.

Environment variables (server side only, never commit them): `ANTHROPIC_API_KEY` (required), `TAVILY_API_KEY` (optional, adds web sources), `LABGEN_MODEL`, `LABGEN_EFFORT`, `LABGEN_MAX_TOKENS` (default 8000), `LABGEN_MAX_USD` (default 5: the most one request may cost, all its model calls together; output is cut short to stay under it), `LABGEN_TIMEOUT_S` (default 150), `LABGEN_RATE_PER_MIN` (10), `LABGEN_RATE_PER_DAY` (100), `LABGEN_DAILY_CALLS` (200 total per day), `LABGEN_ALLOWED_ORIGINS`, `LABGEN_OFF` (kill switch).

## Publishing to the community

**Publish** in the creator sends the saved lab to the shared community gallery, so every device sees it and can star it. The lab also stays saved on the device that made it; if publishing fails (offline, rate limit, server off) the creator says so plainly and nothing is lost. Committed files in `labs/` are separate: they ship with the app as **Featured** and need no publishing.

Publishing answers with an owner token. The app keeps it in localStorage, and it is the only way to edit or delete that lab later, so a lab can be changed from the device that published it. The server stores only a SHA-256 hash of the token. A lab that started as a copy of another one can name it in `remixOf`, and lists show that link.

Endpoints (implementation in `packages/community/src`, served by `api/labs.ts`, `api/labs/star.ts`, `api/labs/report.ts` and locally by `scripts/api-dev.mjs`):

| Request | Answer |
|---|---|
| `GET /api/labs?sort=stars\|new&q=&topic=&cursor=` | `{labs: [{id, spec, author, stars, createdAt, remixOf?, updatedAt?}], next}`. 24 per page; pass `next` back as `cursor`; `next` is `null` on the last page. `q` searches title, summary, topic and author; `topic` is a LabSpec topic. |
| `GET /api/labs?id=<id>` | One lab, or 404. `/lab/<id>` in the app opens it on any device. |
| `GET /api/labs?health=1` | `{store: "redis"\|"memory", available}`. |
| `POST /api/labs` `{spec, author?, remixOf?}` | `201 {id, token, remixOf?}`. The spec must pass `validateLabSpec`; the server gives it a new id (title slug plus a short random suffix). `remixOf` is a community lab id or a featured lab id (`featured:<id>` also works); it is kept only when that lab exists. Body at most 60 KB. |
| `PUT /api/labs?id=<id>` `{spec, author?}` with header `x-owner-token: <token>` | `{id, updatedAt}`. Replaces the spec (validated like a publish) and, when given, the author. The id, stars, creation time and `remixOf` stay. 401 without a token, 403 with the wrong one. |
| `DELETE /api/labs?id=<id>` with header `x-owner-token: <token>` | `{id, deleted: true}`. Removes the lab with its stars and reports. |
| `POST /api/labs/star` `{id, on}` with header `x-device: <token>` | `{id, stars, on}`. Each device token counts once per lab; the app keeps a random token in localStorage. `id` can also be `featured:<lab id>` (a file in `labs/` or a reference example) or `starter:<experience id>` (a starter-pack experience), so those counts are shared by every device too. |
| `GET /api/labs/star` with optional header `x-device: <token>` | `{stars: {"featured:<id>": n, "starter:<id>": n}, starred: [...]}`: the shared count of every featured lab and starter-pack experience, and the ones this device starred. |
| `POST /api/labs/report` `{id}` with header `x-device: <token>` | `{id, reported: true}`. Each device counts once per lab. At `COMMUNITY_HIDE_AT` reports the lab leaves the lists and `?id=` answers 404; its author can still delete it. |

```bash
curl -X POST http://localhost:5190/api/labs -H 'content-type: application/json' \
  -d "{\"spec\": $(cat labs/pendulum-length-and-period.json), \"author\": \"Ada\"}"
curl -X POST http://localhost:5190/api/labs/star -H 'content-type: application/json' \
  -H 'x-device: 0b7c1f2e-demo-device' -d '{"id":"<id from above>","on":true}'
curl -X DELETE 'http://localhost:5190/api/labs?id=<id from above>' -H 'x-owner-token: <token from above>'
curl -X POST http://localhost:5190/api/labs/star -H 'content-type: application/json' \
  -H 'x-device: 0b7c1f2e-demo-device' -d '{"id":"starter:magnets","on":true}'
```

The server knows which featured labs and starter-pack experiences exist from `packages/community/src/catalog.generated.json`. After adding a file to `labs/` or a new experience, run `node packages/community/scripts/sync-catalog.mjs`; the community tests fail while the file is out of date.

The web client in `apps/web/src/creator/community.ts` wraps all of this: `publishLab`, `updateLab`, `deleteLab`, `canEditLab`, `starLab` with `sharedStarKey`, `fetchSharedStars` and `reportLab`.

Content checks: every string in a published or edited lab is stripped of control, zero-width and text-direction characters; the title is capped at 80 characters, the summary at 220 and the author at 40. `COMMUNITY_DENYLIST` (comma-separated words or phrases, matched as whole words, case and accents ignored) refuses a lab whose visible text contains one of them with `422 rejected-content`. Code that serves the handlers can add its own check through the `filter` option of `communityHttpHandler`.

Storage: with `KV_REST_API_URL` and `KV_REST_API_TOKEN` (Vercel KV / Upstash Redis integration; `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` also work) labs live in Redis: a hash per lab, sorted sets for "new" and "stars", a set per lab of the devices that starred it and of the devices that reported it, and a hash of shared star counts for featured labs and the starter pack with a set of devices per key. Without them the server keeps labs in memory, which is right for local development and tests but forgets everything on restart; `?health=1` reports which one is active.

Limits and switches: `COMMUNITY_PUBLISH_PER_HOUR` (publishes per IP per hour, default 10), `COMMUNITY_EDITS_PER_HOUR` (edits and deletes per IP per hour, default 30), `COMMUNITY_STARS_PER_MIN` (stars per IP per minute, default 60), `COMMUNITY_REPORTS_PER_HOUR` (reports per IP per hour, default 20), `COMMUNITY_HIDE_AT` (reports that hide a lab, default 3), `COMMUNITY_MAX_LABS` (total, default 5000), `COMMUNITY_DENYLIST`, `COMMUNITY_ALLOWED_ORIGINS` (extra origins allowed to write), `COMMUNITY_OFF=1` (kill switch: reads and writes answer 503). Writes from other sites are refused, as for `/api/create-lab`.

## LabSpec reference

Source of truth: `packages/labspec/src/types.ts`. Strings are shortened and arrays truncated past the limits below.

| Field | Type | Notes |
|---|---|---|
| `version` | `1` | Always 1. |
| `id` | string | Slug, max 48 chars, equals the filename. |
| `title` | string | Max 80. |
| `summary` | string | One sentence, max 220. |
| `topic` | enum | `forces`, `matter`, `waves`, `life`, `earth`, `space`, `electricity`, `light`, `other`. |
| `input` | object | `{kind, label, min, max, unit}`. `kind` is one of `distance`, `tilt`, `sound`, `light`, `temperature`, `co2`, `touch`. `label` max 48, `unit` max 12. |
| `controls` | array, max 6 | On-screen sliders: `{id, label, min, max, step, value, unit?}`. `value` lies inside `min..max`. |
| `variables` | array, max 24 | `{id, label?, expr, unit?}`. Evaluated in order. |
| `scene` | object | `{background, backdrop?, objects}`. Backgrounds: `lab`, `dark`, `sky`, `water`, `space`, `paper`. Backdrops: see [Look and materials](#look-and-materials). Max 40 objects, drawn in order. |
| `readouts` | array, max 6 | `{label, expr, unit?, digits?}`. `digits` 0..6, default 1. |
| `why` | string | The science, shown on demand. Max 1200. |
| `facts` | array, max 6 | `{text, source?}`. `source` is an http(s) URL. |
| `board` | object, optional | What the kit's board shows while the lab plays: lights, speaker, small screen. See [Board feedback](#board-feedback). |

Identifiers (`id` of a control or variable) match `[A-Za-z_][A-Za-z0-9_]*`, max 32 chars, and cannot be a function or constant name.

### Expressions

Every number in a scene object, variable or readout is a plain math expression, max 300 characters, with no code execution.

- **Names you may read:** `input` (the live input in `input.unit`, between `input.min` and `input.max`), `t` (seconds since the lab started), every control `id`, and every variable defined **earlier** in `variables`.
- **Constants:** `pi`, `tau`.
- **Operators:** `+ - * / %`, `^` (power), parentheses, unary `-` and `!`; comparisons `== != < <= > >=` and logic `&& ||` give 1 or 0; `cond ? a : b`.
- **Functions:** `sin cos tan asin acos atan atan2(y,x) abs sqrt exp log log10 pow(a,b) floor ceil round sign hypot(a,b[,c]) min(...) max(...) clamp(x,lo,hi) lerp(a,b,k) smoothstep(e0,e1,x)`. `min` and `max` take 1 to 8 arguments.

### Scene

Coordinates run **x 0..100 left to right, y 0..62.5 top to bottom** (a 16:10 stage). Colors are `#rgb`, `#rrggbb` or a palette name (`white black gray slate red orange amber yellow lime green teal cyan sky blue indigo violet purple pink brown gold silver copper water leaf`). Anything else becomes a neutral gray.

| `type` | Fields (all expressions unless noted) |
|---|---|
| `body` | `shape` (`circle` or `rect`, literal), `x`, `y` (centre), `w`, `h` (circle uses `w` as diameter), `color`, `label?`, `material?` |
| `line` | `x1 y1 x2 y2`, `color`, `width?` (default 0.4), `arrow?` (boolean, arrowhead at x2,y2), `material?` |
| `field` | `kind` (`lines`, `arrows`, `heat`), `source: [x, y]`, `strength` (roughly 0..1), `color` |
| `wave` | `amplitude`, `wavelength`, `speed`, `y`, `color`. Drawn as `y + amplitude * sin(2*pi*(x - speed*t)/wavelength)` across the stage width (x 0..100). |
| `particles` | `count` (number, max 400), `speed`, `spread` (0..1), `color`, `region: [x, y, w, h]`, `style?` |
| `liquid` | `level` (0..1 of stage height), `color`, `x`, `w`. Drawn in a glass beaker standing on the stage floor. |
| `gauge` | `value`, `min`, `max` (numbers), `label` (string), `x`, `y`, `digits?` |
| `trail` | `x`, `y`, `color`. The fading recent path of the point. |

Every object may also carry an `id`: a stable name of letters, digits, `_` and `-`, at most 32 characters and unique in the scene. When a lab is refined, objects keep their identity by id, so only objects that are really new animate in. Without ids, objects are matched by type and order.

### Board feedback

When a kit is connected, the lab player shows every lab on the board too, each frame: the 3x3 light grid (the kit's two grids mirror it), the speaker and the small screen. The optional `board` section says what to show; any part left out (or the whole section) comes from the lab itself, so a lab without `board` still uses the board.

| Field | Type | Notes | Left out |
|---|---|---|---|
| `lights` | `{level, color?}` | `level` (expression) 0..1 lights that share of the nine lights as a bar graph, bottom row first; the light at the edge of the fill glows in proportion. `color` is a color like the scene's. The screen's side bar shows the same level and color. | `level` = the input's place in its range, `(input - min) / (max - min)`; `color` = the first scene object's color |
| `vessel` | `{level, color?, label?}` | Only for a lab about a liquid. The small screen shows a beaker the board draws itself, filled to `level` (expression, 0..1) with `color` (default `water`); the board tips it by its own motion sensor, so the surface stays level as the child tilts the board. It does not pour. Its two text lines show `label` (max 26 characters) and the live reading; the screen's text stays as the fallback. | the screen shows text |
| `tone` | expression | A steady tone in Hz. 0 or less, or outside human hearing (20 Hz to 20 kHz), is silent. Use it for a quantity that is a pitch or a rate (a string's frequency, a Doppler shift, an orbit's speed), not as background noise. | no tone |
| `beepWhen` | expression | One short beep each time it turns true (non-zero): a bounce, a landing, a crossing, a threshold. Not on the first frame, not while it stays true. | no beeps |
| `screen` | `{title?, readout?}` | `title` max 20 characters; `readout` is the index of the readout shown big (with its unit when value and unit fit 10 characters; the readout's label goes on the last line). | `title` = the lab title (cut to 20); `readout` = 0 |

`labs/buoyancy-and-floating.json` uses `vessel` for its tank: `{ "level": "depth * 2.0 / 56.615", "color": "water", "label": "Tank water level" }`, the same level as its scene's liquid.

Unknown keys and wrong shapes are dropped; an expression that does not parse is an error like any other. Expressions read the same names as readouts. Example, from `labs/pendulum-length-and-period.json`: the lights fill with the kinetic energy share, a beep marks each full swing, the screen shows the period.

```json
"board": {
  "lights": { "level": "ke", "color": "copper" },
  "beepWhen": "theta > 0",
  "screen": { "title": "Pendulum", "readout": 1 }
}
```

### Look and materials

These fields are optional and change only how a lab looks, never how it behaves. Left out, the engine chooses for you; an unknown value is dropped without an error.

| Field | Values | Default when left out |
|---|---|---|
| `scene.backdrop` | `bench` (a lab worktop along the stage floor), `floor` (a floor or ground that suits the background: grass under `sky`, sand under `water`), `grid` (a measuring grid with scale ticks), `none` | `bench` for `lab` and `dark`, `grid` for `paper`, `floor` for `sky` and `water`, `none` for `space` |
| `body.material`, `line.material` | `metal`, `glass`, `wood`, `rubber`, `plastic`, `water`, `matte`, `leaf`, `glow` | Picked from the color: `silver gold copper slate gray` are metal, `brown` is wood, `black` is rubber, `water` and `sky` are water or glass, a long `leaf` or `green` ellipse is a leaf, pale grey hex colors are metal, everything else is plastic |
| `particles.style` | `ball` (shaded spheres), `bubble` (clear bubbles with a rim and a glint), `glow` (bright points with a halo) | `bubble` when the particle region sits under a liquid surface, `glow` for up to 120 particles on a dark stage, otherwise `ball` |
| `gauge.digits` | 0 to 6 decimal places for the value on the dial | Follows the scale: a 0..6 dial shows one decimal, a 0..2500 dial shows none |

What each material does:

- `metal`: polished, with a sky and horizon reflection and a sharp highlight. Bars and posts look brushed. Good for bobs, rods, supports, wires.
- `glass` and `water`: clear, tinted by the color, with a refracting rim and a window reflection. `water` is the stronger tint.
- `wood`: warm grain along the long side with a varnish sheen.
- `rubber`: soft and matte, no sharp highlight.
- `plastic`: satin color with a soft highlight. The usual choice for labels, blocks and housings.
- `matte`: plain diffuse shading, for clay, paper or soil.
- `leaf`: a pointed leaf with a midrib and veins (on an ellipse); a green line with this material reads as a stem.
- `glow`: emits light, with a halo and no shadow. Use it for lamps, LEDs, hot filaments and stars.

Lines with `arrow: true` are always drawn as crisp diagram arrows, whatever the material.

```json
"scene": {
  "background": "lab",
  "backdrop": "bench",
  "objects": [
    { "id": "support", "type": "body", "shape": "rect", "x": "50", "y": "5", "w": "24", "h": "1.6", "color": "slate", "material": "metal" },
    { "id": "rod", "type": "line", "x1": "50", "y1": "6", "x2": "bobX", "y2": "bobY", "color": "silver", "width": "0.35" },
    { "id": "bob", "type": "body", "shape": "circle", "x": "bobX", "y": "bobY", "w": "5", "color": "copper", "material": "metal" },
    { "id": "lamp", "type": "body", "shape": "rect", "x": "80", "y": "8", "w": "6", "h": "1", "color": "amber", "material": "glow" },
    { "id": "timer", "type": "gauge", "value": "period", "min": 0, "max": 6, "label": "Period (s)", "x": "86", "y": "30", "digits": 2 }
  ]
}
```

### A complete example

A ball on a spring that you stretch with your hand, with force and stretch readouts. JSON has no comments, so each part is explained after the file.

```json
{
  "version": 1,
  "id": "hand-driven-spring",
  "title": "A spring you stretch with your hand",
  "summary": "Move your hand to stretch a spring and see the restoring force grow in proportion.",
  "topic": "forces",
  "input": { "kind": "distance", "label": "Hand distance", "min": 5, "max": 60, "unit": "cm" },
  "controls": [
    { "id": "k", "label": "Spring stiffness", "min": 1, "max": 10, "step": 0.5, "value": 4, "unit": "N/m" }
  ],
  "variables": [
    { "id": "stretch", "label": "Stretch", "expr": "clamp((input - 5) / 55, 0, 1) * 0.5", "unit": "m" },
    { "id": "force", "label": "Force", "expr": "k * stretch", "unit": "N" },
    { "id": "ballX", "expr": "20 + stretch * 140" }
  ],
  "scene": {
    "background": "lab",
    "objects": [
      { "type": "body", "shape": "rect", "x": "10", "y": "31", "w": "3", "h": "20", "color": "slate" },
      { "type": "line", "x1": "11.5", "y1": "31", "x2": "ballX", "y2": "31", "color": "gray", "width": "0.6" },
      { "type": "body", "shape": "circle", "x": "ballX", "y": "31", "w": "8", "h": "8", "color": "blue" },
      { "type": "line", "x1": "ballX", "y1": "40", "x2": "ballX - force * 8", "y2": "40", "color": "red", "arrow": true }
    ]
  },
  "readouts": [
    { "label": "Stretch", "expr": "stretch * 100", "unit": "cm", "digits": 0 },
    { "label": "Force", "expr": "force", "unit": "N", "digits": 2 }
  ],
  "why": "A spring pulls back with a force proportional to how far it is stretched (Hooke's law): F = k x. A stiffer spring gives a larger force for the same stretch.",
  "facts": [{ "text": "Hooke's law holds only until the spring is stretched past its elastic limit." }]
}
```

- `input` declares what drives the lab: a distance from 5 to 60 cm. Without a kit the same value comes from the phone or a touch slider (see [SENSORS.md](SENSORS.md)).
- `controls` adds one slider; its id `k` is now a name in every expression.
- `variables` run top to bottom: `force` may use `stretch` and `k`, `ballX` may use `stretch`.
- `scene.objects` are drawn in order, so the wall is behind the spring, the spring behind the ball.
- `readouts` show live numbers; `why` and `facts` back the science.
- There is no `board` section, so on a kit the lights fill as the hand moves away (the input's place in 5..60 cm), in the wall's slate, and the screen shows the title over the stretch. Add `"board": { "lights": { "level": "force / 5", "color": "red" }, "screen": { "readout": 1 } }` to show the force instead (5 N is the largest force this lab reaches: k = 10 N/m times 0.5 m).

Validate it with `npm run lab:validate` before committing.
