# Extension guide for instrument partners

This guide is the technical handoff for a partner who wants to add a module, publish a lesson for it, and run TOGETHER Science on their own machines. Modules and lessons are data, so none of this requires changing the application's source code.

| You want to | You write | You run |
|---|---|---|
| Make a new module usable | One JSON file in `registry/modules/` | `npm run exp:validate`, then the conformance suite on a real capture |
| Publish a lesson | One folder in `experiments/` | `npm run exp:new`, `npm run exp:validate`, `npm run exp:pack` |
| Host it for a school | Nothing new | `npm ci`, `npm run build`, serve `apps/web/dist` |

## 1. Add a module descriptor

A module becomes usable when the capability registry describes it. The descriptor says which channels the module provides, in which units and at which rate, and which firmware event key feeds each channel. The compiler, the runtime, the bridge, the Kits planner and the authoring tools all read the same file.

1. **Collect the vendor facts.** Keep the raw output next to the descriptor so every value can be traced.

   ```bash
   python -m venv .venv-atech
   .venv-atech/Scripts/python -m pip install --pre atech      # Windows; use .venv-atech/bin/python elsewhere
   .venv-atech/Scripts/atech info <module_id> --json > registry/raw/info-<module_id>.json
   ```

2. **Write `registry/modules/<module_id>.json`.** It is a `ModuleDescriptor`, with a JSON Schema at [docs/schema/module-descriptor.schema.json](../../schema/module-descriptor.schema.json). Copy [distance_sensor.json](../../../registry/modules/distance_sensor.json) as a starting point. The fields that matter most:
   - `channels[].id`: a stable namespaced id such as `climate.temperature`. Lessons refer to it, so it never changes once published.
   - `channels[].quantity`: kind, unit and one plain sentence on what the number means.
   - `rateHz` with `evidence`: `documented` for the vendor's figure, `measured-on-configuration` only with a capture in `evidence/`, or `unknown`.
   - `cautions`: what a teacher must know, shown wherever the channel is used.
   - `eventKeys`: the firmware key for each channel, using the `<instance>` placeholder so the same file works on any board.
   - `status`: `tested` only after a real board has produced measured evidence; otherwise `documented-untested`.

3. **List it** in [registry/index.json](../../../registry/index.json) with its id, name, status, file and channel ids.

4. **Check it.** `npm run exp:validate` loads every descriptor before compiling the lessons, so a schema error or a slower declared rate shows up at once in every lesson that depends on it. In the app, the Kits space accepts a pasted descriptor and shows which library lessons it would make runnable.

5. **Measure it.** Record a capture from a real board and run the conformance suite. It replays the capture through the runtime, measures each channel's rate with a 95% confidence interval, and reports gaps, duplicates and clock problems. It fails when the measured rate does not reproduce the declared one.

   ```bash
   python bridge/bridge.py --source serial --port <PORT> --record fixtures/recorded/<date>-<module>-<what>.ndjson --duration 60
   node --import tsx scripts/conformance.mjs --descriptor registry/modules/<module_id>.json --capture fixtures/recorded/<file>.ndjson --out evidence/conformance/<name>.json
   ```

   Only then mark the channel `measured-on-configuration` and cite the report in its cautions.

The full field reference and the bridge protocol are in [docs/adapters.md](../../adapters.md).

## 2. Write an experiment package

A lesson is a folder with one `experiment.yaml` manifest, teacher and student text, and labelled fixtures. The manifest declares the question, the channels it needs and at what rate, the variables and their sources, an analysis built only from named operators, an optional model in a safe expression language, and how the scene and plots bind to data. Packages contain no code, which is why one school can safely install another school's lesson.

```bash
npm run exp:new -- climate.window-open --title "What happens to the air when a window opens?"
# edit experiments/climate.window-open/experiment.yaml and its content/ files
npm run exp:validate -- climate.window-open
```

Each finding names its place in the manifest and offers a fix. A lesson that asks for something the instrument cannot observe, such as a rate the firmware does not deliver or a quantity no channel provides, is refused with the reason. Read every warning before publishing.

Fixtures make a lesson usable before any hardware is connected. A fixture is labelled `recorded` (a real capture, with its origin) or `synthetic` (with the truth it encodes stated), and the app always shows synthetic data as Rehearsal. Open the draft in the app's Studio to rehearse it in the Lab.

[docs/experiments.md](../experiments.md) is the full authoring guide: every manifest section, the operator catalogue, model grammar, scene templates, evidence classes and diagnostic codes.

## 3. Validate and pack

```bash
npm run exp:validate -- <id>
npm run exp:pack -- <id>
# Packed dist/packages/<id>-<version>.tgpkg
```

`exp:pack` refuses a lesson with errors, then writes a `.tgpkg`: a zip of the folder plus `together-package.json`, which records the format version, the manifest hash, a sha-256 for every file and a package hash over all of them. The same files always give the same hash. Unpacking checks names, sizes, file types, checksums and the schema version before anything is shown. To install, drop the `.tgpkg` onto the Library page or open a share link to it.

A validation status belongs to one version. A new version or a fork starts at `draft` and never inherits a hardware-tested badge, because that badge needs evidence from a matching configuration.

## 4. Local deployment

The application is a static web app with one optional serverless function. A school or partner can host it on any static host, or run it on one computer.

```bash
npm ci
npm run build          # packs every valid lesson into the library, then builds the app
npx vite preview --port 5181 --strictPort    # run inside apps/web to serve apps/web/dist locally
```

- **Hosting.** `vercel.json` holds the build settings and security headers for Vercel. Any other static host works if it serves `apps/web/dist`, rewrites unknown paths to `index.html`, and sends the headers listed in `vercel.json`.
- **Instrument connection.** Web Serial works in desktop Chromium browsers. For other desktop browsers, run the bridge on the computer the board is plugged into (`python bridge/bridge.py`); it listens on 127.0.0.1 only and accepts connections from an exact list of origins. Add your own hosted origin with `--allow-origin https://your-site`.
- **Offline.** Once the app has loaded, installed lessons are cached by a service worker and run without a network connection. Acquisition, analysis and rendering never need a server.
- **Authoring assistant.** Optional. Without a key the Studio reports the assistant as unavailable and everything else works unchanged. A school deployment can leave it switched off.

## 5. Maintenance

- **SDK and firmware.** The registry records the Atech SDK version it was built from (`registry/index.json`). After an SDK or firmware change, record a fresh capture and re-run the conformance suite before changing any rate.
- **Lessons.** Fix a lesson by publishing a new version, never by editing an installed one. Runs saved against the old version still resolve.
- **Checks.** CI runs typecheck, tests, lesson validation and the production build on every push and pull request. Run the same four commands locally before a release: `npm run typecheck`, `npm test`, `npm run exp:validate`, `npm run build`.
- **Deploy check.** `node scripts/check-deploy.mjs https://<your-site>` verifies the page, the bundle, the library index and the health endpoint.

## 6. Security, privacy and licensing assumptions

- **No code in packages.** Lessons use named operators and a safe expression grammar only. The unpacker rejects path traversal, absolute paths, code files, scripts in markdown, oversized archives and checksum mismatches.
- **The board stays local.** The bridge binds to 127.0.0.1, checks the browser origin, and accepts a small fixed command set that cannot upload firmware or send arbitrary actions to the board.
- **Privacy.** Runs, installed lessons and classroom groups are stored in the browser on the device. Groups use made-up names. Nothing about students is sent to a server. The optional authoring assistant sends the teacher's lesson request to an external model provider through the server-side function; it can be switched off with `AUTHORING_OFF=1`.
- **Secrets.** The assistant's key lives only in server-side environment variables and is never sent to the browser.
- **Licensing.** The application code is MIT. Included lessons are CC-BY-4.0, recorded in each manifest's `provenance.license`, and partners choose the licence for their own lessons. The Atech Python SDK is MIT per PyPI. Atech's module 3D files carry no stated licence and are not bundled ([assets-licence.md](assets-licence.md)).

## Handoff checklist

- [ ] Descriptor written, listed in `registry/index.json`, raw vendor output saved in `registry/raw/`.
- [ ] `npm run exp:validate` passes for every lesson.
- [ ] A real capture and a conformance report in `evidence/` before any rate is marked measured.
- [ ] At least one lesson for the module, with labelled fixtures, packed with `npm run exp:pack`.
- [ ] Package installed in a second browser or on a second computer and run once.
- [ ] Hosting, bridge origin and assistant setting decided for each deployment.
