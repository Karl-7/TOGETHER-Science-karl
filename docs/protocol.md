# Protocol

Every shape that crosses a module boundary is defined once, as a zod schema in [`packages/protocol/src/index.ts`](../packages/protocol/src/index.ts). The web app, every package, the experiment CLI and the experiment files on disk validate against those schemas, and the bridge produces messages that match them. The protocol is at version `0.1.0` (`PROTOCOL_VERSION`). Changes are additive, and a breaking change bumps the version.

JSON Schema copies of the main types live in [`docs/schema`](schema), so tools in any language can validate packages, registry files and bridge traffic without TypeScript. They are generated, never edited by hand.

```bash
node --import tsx scripts/gen-schema.mjs          # regenerate docs/schema/*.schema.json
node --import tsx scripts/gen-schema.mjs --check  # exit 1 if any file is out of date
```

| Schema | Type | Where it appears |
|---|---|---|
| [experiment-manifest.schema.json](schema/experiment-manifest.schema.json) | `ExperimentManifest` | `experiments/<id>/experiment.yaml` |
| [sample.schema.json](schema/sample.schema.json) | `Sample` | Adapter output, bridge `samples` messages |
| [station-profile.schema.json](schema/station-profile.schema.json) | `StationProfile` | Bridge `hello`, run records |
| [module-descriptor.schema.json](schema/module-descriptor.schema.json) | `ModuleDescriptor` | `registry/modules/<id>.json` |
| [bridge-message.schema.json](schema/bridge-message.schema.json) | `BridgeMessage` | Bridge to app over `ws://127.0.0.1:8787` |
| [bridge-command.schema.json](schema/bridge-command.schema.json) | `BridgeCommand` | App to bridge |
| [compile-report.schema.json](schema/compile-report.schema.json) | `CompileReport` | Compiler output |
| [run-record.schema.json](schema/run-record.schema.json) | `RunRecord` | The run store and run exports |
| [library-entry.schema.json](schema/library-entry.schema.json) | `LibraryEntry` | Each row of `library/index.json` |

The JSON Schemas accept what the zod schemas accept. Fields with a default may be left out, and unknown fields are allowed, because zod drops them (the compiler reports them as `UNKNOWN_FIELD` warnings so typos are still caught).

## Evidence and sources

Two small enumerations carry the project's central promise, that nobody can mistake a model or a rehearsal for a measurement.

`SourceKind` says where a stream of samples came from. It is `physical-live` (an instrument, now), `physical-recorded` (an instrument, replayed from a capture), `synthetic-fixture` (generated rehearsal data, labelled Rehearsal) or `theoretical`. A sample keeps its source kind for life and is never relabelled after recording.

`EvidenceClass` says what a displayed value is. It is `measured`, `derived`, `predicted` or `illustrative`, and it is attached to analysis outputs, scene bindings and scene nodes. [experiments.md](experiments.md#evidence-classes) explains how each class is assigned and checked.

## Quantities and units

A `Quantity` pairs a `QuantityKind` (such as `length`, `time`, `frequency`, `temperature`, `temperature-difference`, `concentration` or `dimensionless`) with a unit string, an optional coordinate frame and a plain-language meaning. Unit strings such as `mm`, `m/s^2`, `degC`, `%RH` or `1` are parsed by `@together/units`, which keeps temperature scales with an offset apart from temperature differences.

## Sample

A `Sample` is one normalized observation, the unit of everything the runtime records.

- `stationId`, `channelId` and an optional `runId` say where it belongs.
- `t` is the time in seconds in its `clockDomain`, which is `device-monotonic` (the board's own clock), `host-monotonic` (the computer's monotonic clock when the data arrived), `host-wall` or `fixture`. Durations are only taken within one monotonic domain.
- `seq` is a sequence number (the device frame counter when the firmware sends one), and `hostReceivedAt` is the host wall time in milliseconds, kept for audit and never used for durations.
- `value` is a number, a number array, a `GridValue` (`rows`, `cols` and row-major `values` where `null` marks a zone with no valid reading), a `WaveformValue` (`rateHz` and `samples`), a string or a boolean.
- `unit` and `source` travel with every sample.
- `quality` lists flags, `ok` or any of `invalid`, `out-of-range`, `saturated`, `stale`, `gap-before`, `duplicate`, `clock-regression`, `uncalibrated` and `interpolated-for-display`. Flags are added, never used to change or replace a value.
- `calibrationRef` and `raw` (the original device packet, kept when small) make each sample traceable.

## Instruments

A `ChannelCapability` describes one thing an instrument can measure. It has a stable id such as `tof.min_distance`, a label, a quantity, a shape (`scalar`, `vector3`, `grid`, `waveform` or `event`), and optionally a range, resolution and rate. It also records whether calibration is required, the evidence level for its numbers (`documented`, `measured-on-configuration` or `unknown`) and the cautions a teacher should see.

A `ModuleDescriptor` groups the channels of one Atech module with the firmware event keys that feed them and a status (`tested`, `documented-untested` or `planned`). The registry in `registry/modules` is a folder of these, and [adapters.md](adapters.md) explains how to write one.

A `StationProfile` describes a real station, meaning the board, the firmware name, version and optional hash, the transport (`bridge-ws`, `web-serial`, `recorded` or `synthetic`), the placed modules with their instance names and ports, the channels actually available (possibly with measured rates), the calibrations in force, and a `configurationHash` that identifies the whole configuration. Hardware-tested claims and run records point at that hash, so a claim always names the exact setup it was made on.

A `StationState` is one of `disconnected`, `permission-required`, `connected-unverified`, `configuration-mismatch`, `calibration-required`, `ready`, `recording`, `interrupted`, `recovering` or `completed`. A `Calibration` records the method, parameters, reference and residuals for one channel on one station.

## ExperimentManifest

The `ExperimentManifest` is the portable, executable unit, written as `experiment.yaml` with the schema id `together.experiment/0.1`. Its sections are identity, `learning`, `apparatus`, `variables`, `acquisition`, `analysis`, `models`, `visualization`, `learner`, `safety`, `provenance` and `status`. [experiments.md](legacy/experiments.md) walks through each one.

Manifests are identified by `hashManifest`, a SHA-256 over key-sorted canonical JSON that gives the same result in browsers and Node. The `status` section is left out of that hash, so recording that a version ran on a station does not change the identity its runs point back to.

## CompileReport

`compile(manifest, { station, registry })` returns a `CompileReport`.

- `manifestHash` and `stationConfigurationHash` say what was compiled against what.
- `readiness` is one of `ready`, `needs-calibration`, `needs-apparatus`, `compatible-alternative`, `missing-module`, `rehearsal-only` or `invalid`.
- `diagnostics` is a list of `CompilerDiagnostic`, each with a severity (`error`, `warning`, `pending-test` or `suggestion`), a stable code, a JSON pointer into the manifest, a message and remedies. A remedy may carry a JSON-Patch-like `patch` that the Studio applies after the teacher approves it.
- `traces` holds the backward trace of each variable to its raw sources. An empty list of roots means the variable cannot be observed.
- `resolvedChannels` maps each requirement to the channel chosen on this station.
- `plan` is the analysis node ids in execution order.
- `compiledAt` and `compilerVersion` date the report.

## RunRecord

A `RunRecord` is the append-only evidence of one run. It names the experiment (id, version and manifest hash) and the station (id, configuration hash, board and firmware), the source kind, the calibrations in force and the analysis version. Each `Trial` holds its index, condition values, manual measurements (value, unit and instrument), the student's prediction, start and end times, a state (`recording`, `completed`, `interrupted` or `excluded`, with a reason), and the range of the run's samples it covers.

`derived` holds analysis outputs keyed by node id, which can always be recomputed from the raw samples. `quality` counts samples, gaps and invalid readings and gives the observed rate. `annotations` anchor notes to a trial, a time range or a scene node. `revisions` are appended and originals are never edited.

## LibraryEntry

A `LibraryEntry` is one row of the catalog, with the id, version, title, summary, family, question, mode, duration, required channels, validation status, a hardware-tested flag, authors, licence, parent, the package hash, the relative `href` of the `.tgpkg`, and a sharing level (`public`, `school` or `private`). `npm run build` writes `apps/web/public/library/index.json` as an array of these.

Package archives carry their own metadata file, `together-package.json`, written by `packExperiment` in `@together/library`. It records the package format and version, the experiment id, version and schema, the manifest hash, a package hash, and the path, size, sha-256, kind and fixture label of every file.

## Bridge messages

`BridgeMessage` is a discriminated union on `type`.

- `hello` carries `bridgeVersion`, `protocol` and the `StationProfile` (or `null` before any module is known).
- `status` carries a `StationState`, an optional `detail`, and `observedRateHz` per channel.
- `samples` carries an array of `Sample`.
- `log` carries a `level` (`info`, `warn` or `error`) and a `message`.

`BridgeCommand` is `describe`, `start` (with `runId` and `channels`), `stop` (with `runId`) or `indicate` (with `state` set to `ready`, `recording`, `done` or `off`). Commands are deliberately limited to these, and none can send firmware or arbitrary actions to the board. [adapters.md](adapters.md#the-bridge-protocol) shows examples.
