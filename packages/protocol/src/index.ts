/**
 * @together/protocol — the single source of truth for every shape that crosses a module boundary.
 *
 * Every package, the web app, the bridge (via the generated JSON Schema) and every experiment
 * package on disk validates against these schemas. Change rules: additive only. A breaking change
 * bumps PROTOCOL_VERSION and needs the lead's sign-off.
 */
import { z } from 'zod';

export const PROTOCOL_VERSION = '0.1.0';

// ---------------------------------------------------------------------------------------------
// Evidence: where a number came from. These four labels travel with data everywhere (UI, export).
// ---------------------------------------------------------------------------------------------

/** Where a stream of samples originates. Never relabel after recording. */
export const SourceKind = z.enum(['physical-live', 'physical-recorded', 'synthetic-fixture', 'theoretical']);
export type SourceKind = z.infer<typeof SourceKind>;

/** What a displayed value is. Measured comes from a sensor or a labelled manual entry. */
export const EvidenceClass = z.enum(['measured', 'derived', 'predicted', 'illustrative']);
export type EvidenceClass = z.infer<typeof EvidenceClass>;

/** Human labels for the persistent mode indicator (never colour alone). */
export const SOURCE_LABEL: Record<SourceKind, string> = {
  'physical-live': 'Live physical',
  'physical-recorded': 'Recorded physical',
  'synthetic-fixture': 'Rehearsal',
  theoretical: 'Theory',
};

// ---------------------------------------------------------------------------------------------
// Quantities and units. Unit strings are parsed by @together/units (e.g. "mm", "m/s", "m/s^2",
// "degC", "deg", "Hz", "ppm", "%RH", "1"). Dimension algebra lives there, not here.
// ---------------------------------------------------------------------------------------------

export const QuantityKind = z.enum([
  'length', 'time', 'frequency', 'speed', 'acceleration', 'angle', 'angular-rate',
  'temperature', 'temperature-difference', 'relative-humidity', 'concentration',
  'acceleration-g', 'signal-level', 'count', 'dimensionless', 'mass', 'other',
]);
export type QuantityKind = z.infer<typeof QuantityKind>;

export const Quantity = z.object({
  kind: QuantityKind,
  unit: z.string(),
  /** Coordinate frame for vectors/positions, e.g. "sensor", "apparatus". */
  frame: z.string().optional(),
  /** Plain-language meaning, e.g. "distance from sensor window to nearest target in zone". */
  semantics: z.string().optional(),
});
export type Quantity = z.infer<typeof Quantity>;

// ---------------------------------------------------------------------------------------------
// Samples: the normalized observation every adapter emits.
// ---------------------------------------------------------------------------------------------

export const GridValue = z.object({
  rows: z.number().int().positive(),
  cols: z.number().int().positive(),
  /** Row-major; null = invalid/no target for that zone. Never fabricate missing zones. */
  values: z.array(z.number().nullable()),
});
export type GridValue = z.infer<typeof GridValue>;

export const WaveformValue = z.object({ rateHz: z.number().positive(), samples: z.array(z.number()) });
export type WaveformValue = z.infer<typeof WaveformValue>;

export const SampleValue = z.union([z.number(), z.array(z.number()), GridValue, WaveformValue, z.string(), z.boolean()]);
export type SampleValue = z.infer<typeof SampleValue>;

export const QualityFlag = z.enum(['ok', 'invalid', 'out-of-range', 'saturated', 'stale', 'gap-before', 'duplicate', 'clock-regression', 'uncalibrated', 'interpolated-for-display']);
export type QualityFlag = z.infer<typeof QualityFlag>;

export const Sample = z.object({
  runId: z.string().optional(),
  stationId: z.string(),
  channelId: z.string(),
  seq: z.number().int().optional(),
  /** Seconds in `clockDomain`. Use monotonic clocks for durations. */
  t: z.number(),
  clockDomain: z.enum(['device-monotonic', 'host-monotonic', 'host-wall', 'fixture']),
  /** Host receive time (ms since epoch) for audit; never used for durations. */
  hostReceivedAt: z.number().optional(),
  value: SampleValue,
  unit: z.string(),
  source: SourceKind,
  quality: z.array(QualityFlag).default(['ok']),
  calibrationRef: z.string().optional(),
  /** Original device packet for traceability (kept when small). */
  raw: z.unknown().optional(),
});
export type Sample = z.infer<typeof Sample>;

// ---------------------------------------------------------------------------------------------
// Instruments: modules, channels, stations. The capability registry is data, not code.
// ---------------------------------------------------------------------------------------------

export const EvidenceLevel = z.enum(['documented', 'measured-on-configuration', 'unknown']);
export type EvidenceLevel = z.infer<typeof EvidenceLevel>;

export const ChannelCapability = z.object({
  /** Stable id used by experiments, e.g. "tof.min_distance", "tof.zones", "imu.accel". */
  id: z.string(),
  label: z.string(),
  quantity: Quantity,
  /** `vector`: a fixed-length list of numbers that is not a 3-axis quantity (see the channel's semantics). */
  shape: z.enum(['scalar', 'vector3', 'vector', 'grid', 'waveform', 'event']),
  gridShape: z.tuple([z.number().int(), z.number().int()]).optional(),
  range: z.tuple([z.number(), z.number()]).optional(),
  resolution: z.number().optional(),
  /** Documented maximum, or measured on a station (see evidence). */
  rateHz: z.number().optional(),
  calibrationRequired: z.boolean().default(false),
  evidence: EvidenceLevel,
  /** Known pitfalls shown to teachers and checked by the compiler. */
  cautions: z.array(z.string()).default([]),
});
export type ChannelCapability = z.infer<typeof ChannelCapability>;

export const ModuleDescriptor = z.object({
  /** Atech module id from `atech list-modules` (e.g. "distance_sensor"). */
  id: z.string(),
  vendor: z.string().default('Atech'),
  name: z.string(),
  ports: z.number().int().positive().default(1),
  channels: z.array(ChannelCapability),
  /** Firmware event keys that feed each channel, e.g. {"tof.min_distance": "<instance>_min_distance"}. */
  eventKeys: z.record(z.string()).default({}),
  /** A firmware that is a fixed set of other modules (e.g. firmware/labbase): the modules and ports it places. */
  composes: z.array(z.object({ moduleId: z.string(), instance: z.string(), ports: z.array(z.number().int()) })).optional(),
  docsUrl: z.string().optional(),
  modelUrl: z.string().optional(),
  status: z.enum(['tested', 'documented-untested', 'planned']),
  notes: z.array(z.string()).default([]),
});
export type ModuleDescriptor = z.infer<typeof ModuleDescriptor>;

export const StationState = z.enum([
  'disconnected', 'permission-required', 'connected-unverified', 'configuration-mismatch',
  'calibration-required', 'ready', 'recording', 'interrupted', 'recovering', 'completed',
]);
export type StationState = z.infer<typeof StationState>;

export const StationProfile = z.object({
  stationId: z.string(),
  label: z.string(),
  boardId: z.string(),
  firmware: z.object({ name: z.string(), version: z.string(), hash: z.string().optional() }),
  transport: z.enum(['bridge-ws', 'web-serial', 'recorded', 'synthetic']),
  modules: z.array(z.object({ moduleId: z.string(), instance: z.string(), ports: z.array(z.number().int()) })),
  /** Channels actually available on this station (subset of module channels, possibly with measured rates). */
  channels: z.array(ChannelCapability),
  calibrations: z.array(z.string()).default([]),
  configurationHash: z.string(),
});
export type StationProfile = z.infer<typeof StationProfile>;

export const Calibration = z.object({
  id: z.string(),
  stationId: z.string(),
  channelId: z.string(),
  method: z.string(),
  createdAt: z.string(),
  /** e.g. offset/scale in channel unit; or zone-angle map reference. */
  parameters: z.record(z.unknown()),
  referenceDescription: z.string(),
  residuals: z.array(z.number()).optional(),
  evidenceRef: z.string().optional(),
});
export type Calibration = z.infer<typeof Calibration>;

// ---------------------------------------------------------------------------------------------
// Experiment package manifest — the portable, executable unit. Lives at experiments/<id>/experiment.yaml
// ---------------------------------------------------------------------------------------------

/** Where a variable's value comes from. Every variable must trace to one of these. */
export const VariableSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('channel'), capability: z.string() }),
  z.object({ kind: z.literal('manual'), instrument: z.string(), resolution: z.number().optional() }),
  z.object({ kind: z.literal('derived'), node: z.string() }),
  z.object({ kind: z.literal('model'), model: z.string() }),
  z.object({ kind: z.literal('condition') }),
]);
export type VariableSource = z.infer<typeof VariableSource>;

export const Variable = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string(),
  quantity: QuantityKind,
  unit: z.string(),
  role: z.enum(['independent', 'dependent', 'controlled', 'observed']),
  source: VariableSource,
  description: z.string().optional(),
});
export type Variable = z.infer<typeof Variable>;

export const RequiredCapability = z.object({
  id: z.string(),
  /** Acceptable channel capability ids, in preference order. Alternatives must measure the same thing. */
  accepts: z.array(z.string()).min(1),
  minRateHz: z.number().optional(),
  why: z.string(),
});
export type RequiredCapability = z.infer<typeof RequiredCapability>;

/** One node of the analysis graph. `op` names a vetted operator from @together/operators. */
export const AnalysisNode = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  op: z.string(),
  /** Input name -> reference: "channel:<capability>", "var:<variableId>", "node:<nodeId>", "model:<modelId>". */
  inputs: z.record(z.string()),
  params: z.record(z.unknown()).default({}),
  label: z.string().optional(),
});
export type AnalysisNode = z.infer<typeof AnalysisNode>;

/** A theoretical model as a safe structured expression (evaluated by a sandboxed interpreter, never eval). */
export const ModelSpec = z.object({
  id: z.string(),
  label: z.string(),
  /** Expression over named symbols, e.g. "2*pi*sqrt(L/g)". Grammar: numbers, symbols, + - * / ^, pi, sqrt, sin, cos, exp, log, abs. */
  expression: z.string(),
  output: z.object({ symbol: z.string(), quantity: QuantityKind, unit: z.string() }),
  symbols: z.record(z.object({ quantity: QuantityKind, unit: z.string(), from: z.string().optional(), value: z.number().optional() })),
  assumptions: z.array(z.string()).default([]),
  validity: z.string().optional(),
});
export type ModelSpec = z.infer<typeof ModelSpec>;

export const SceneBinding = z.object({
  /** Scene node path, e.g. "target.position.z" or "lattice.zones". */
  target: z.string(),
  /** "channel:..", "node:..", "var:..", "model:..". */
  source: z.string(),
  unit: z.string(),
  frame: z.string().optional(),
  evidence: EvidenceClass,
});
export type SceneBinding = z.infer<typeof SceneBinding>;

export const PlotSpec = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.enum(['timeseries', 'scatter', 'bar', 'heatmap', 'spectrum']),
  x: z.string(),
  y: z.array(z.string()),
  overlays: z.array(z.string()).default([]),
});
export type PlotSpec = z.infer<typeof PlotSpec>;

export const ValidationStatus = z.enum([
  'draft', 'schema-valid', 'compiled', 'rehearsal-tested', 'hardware-tested', 'teacher-reviewed', 'withdrawn',
]);
export type ValidationStatus = z.infer<typeof ValidationStatus>;

export const CurriculumLink = z.object({
  framework: z.string(),
  code: z.string(),
  version: z.string(),
  sourceUrl: z.string(),
  note: z.string(),
  reviewed: z.boolean().default(false),
});

export const ExperimentManifest = z.object({
  schema: z.literal('together.experiment/0.1'),
  id: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  title: z.string(),
  summary: z.string(),
  family: z.enum(['mechanics', 'kinematics', 'optics-sensing', 'acoustics', 'thermal', 'environment', 'computing', 'engineering', 'other']),
  learning: z.object({
    question: z.string(),
    objective: z.string(),
    mode: z.enum(['guided', 'inquiry', 'mystery', 'demonstration']),
    prerequisites: z.array(z.string()).default([]),
    ageBand: z.string().optional(),
    durationMin: z.object({ value: z.number(), basis: z.enum(['estimated', 'tested']) }).optional(),
    curriculum: z.array(CurriculumLink).default([]),
    misconceptions: z.array(z.string()).default([]),
  }),
  apparatus: z.object({
    objects: z.array(z.string()),
    requires: z.array(RequiredCapability),
    setup: z.array(z.object({ id: z.string(), text: z.string(), check: z.string().optional() })),
  }),
  variables: z.array(Variable),
  acquisition: z.object({
    trials: z.object({
      conditions: z.array(z.object({ variable: z.string(), values: z.array(z.number()).optional(), entered: z.enum(['manual', 'preset']).default('manual') })).default([]),
      repeats: z.number().int().positive().default(1),
    }),
    durationS: z.number().positive(),
    minRateHz: z.number().positive().optional(),
    /** Expected signal frequency range, used by the compiler's aliasing check. */
    expectedFrequencyHz: z.object({ min: z.number().nonnegative().optional(), max: z.number().positive() }).optional(),
    missingData: z.enum(['flag', 'flag-and-exclude']).default('flag'),
  }),
  analysis: z.array(AnalysisNode),
  models: z.array(ModelSpec).default([]),
  visualization: z.object({
    scene: z.string(),
    bindings: z.array(SceneBinding).default([]),
    plots: z.array(PlotSpec).default([]),
  }),
  learner: z.object({
    prediction: z.object({ prompt: z.string(), kind: z.enum(['choice', 'value', 'sketch']), choices: z.array(z.string()).optional(), unit: z.string().optional() }).optional(),
    prompts: z.array(z.string()).default([]),
    roles: z.array(z.string()).default(['operator', 'predictor', 'observer', 'analyst', 'explainer']),
    hints: z.array(z.string()).default([]),
    conclusion: z.string().optional(),
  }),
  safety: z.object({
    scope: z.string(),
    supervision: z.enum(['none', 'teacher-present', 'teacher-led']),
    stopConditions: z.array(z.string()).default([]),
  }),
  provenance: z.object({
    authors: z.array(z.string()).min(1),
    license: z.string(),
    parent: z.object({ id: z.string(), version: z.string(), hash: z.string().optional() }).optional(),
    createdWith: z.enum(['hand-authored', 'studio', 'studio-ai-assisted']).default('hand-authored'),
    changelog: z.array(z.object({ version: z.string(), note: z.string(), scope: z.enum(['content', 'protocol', 'analysis', 'visual']) })).default([]),
  }),
  status: z.object({
    validation: ValidationStatus,
    /** Station configuration hashes this version actually ran on, with evidence links. */
    hardwareTested: z.array(z.object({ configurationHash: z.string(), boardId: z.string(), date: z.string(), evidence: z.string() })).default([]),
    reviewedBy: z.array(z.object({ role: z.string(), date: z.string(), note: z.string() })).default([]),
  }),
});
export type ExperimentManifest = z.infer<typeof ExperimentManifest>;

// ---------------------------------------------------------------------------------------------
// Compiler output
// ---------------------------------------------------------------------------------------------

export const DiagnosticSeverity = z.enum(['error', 'warning', 'pending-test', 'suggestion']);
export type DiagnosticSeverity = z.infer<typeof DiagnosticSeverity>;

export const Remedy = z.object({
  label: z.string(),
  /** Optional machine-applicable JSON-Patch-like edit the Studio can apply after teacher approval. */
  patch: z.array(z.object({ op: z.enum(['add', 'replace', 'remove']), path: z.string(), value: z.unknown().optional() })).optional(),
});
export type Remedy = z.infer<typeof Remedy>;

export const CompilerDiagnostic = z.object({
  severity: DiagnosticSeverity,
  /** Stable code, e.g. "UNIT_MISMATCH", "UNOBSERVABLE_VARIABLE", "SAMPLING_ALIAS", "CAPABILITY_MISSING". */
  code: z.string(),
  /** JSON pointer into the manifest, e.g. "/analysis/2/inputs/signal". */
  path: z.string(),
  message: z.string(),
  remedies: z.array(Remedy).default([]),
});
export type CompilerDiagnostic = z.infer<typeof CompilerDiagnostic>;

export const Readiness = z.enum([
  'ready', 'needs-calibration', 'needs-apparatus', 'compatible-alternative', 'missing-module', 'rehearsal-only', 'invalid',
]);
export type Readiness = z.infer<typeof Readiness>;

/** Backward trace of a variable to its raw sources. Empty `roots` => unobservable. */
export const ObservabilityTrace = z.object({
  variable: z.string(),
  roots: z.array(z.string()),
  conditionalOn: z.array(z.string()).default([]),
});

export const CompileReport = z.object({
  manifestHash: z.string(),
  stationConfigurationHash: z.string().optional(),
  readiness: Readiness,
  diagnostics: z.array(CompilerDiagnostic),
  traces: z.array(ObservabilityTrace),
  /** capability id -> chosen station channel id. */
  resolvedChannels: z.record(z.string()),
  /** Topologically ordered node ids. */
  plan: z.array(z.string()),
  compiledAt: z.string(),
  compilerVersion: z.string(),
});
export type CompileReport = z.infer<typeof CompileReport>;

// ---------------------------------------------------------------------------------------------
// Runs: append-only evidence records.
// ---------------------------------------------------------------------------------------------

export const Annotation = z.object({
  id: z.string(),
  author: z.string(),
  createdAt: z.string(),
  anchor: z.object({ trialId: z.string().optional(), t0: z.number().optional(), t1: z.number().optional(), sceneNode: z.string().optional() }),
  text: z.string(),
});

export const Trial = z.object({
  id: z.string(),
  index: z.number().int(),
  conditions: z.record(z.number()),
  /** Manual measurements entered for this trial (value + unit + instrument). */
  manual: z.record(z.object({ value: z.number(), unit: z.string(), instrument: z.string() })).default({}),
  prediction: z.unknown().optional(),
  startedAt: z.string(),
  endedAt: z.string().optional(),
  state: z.enum(['recording', 'completed', 'interrupted', 'excluded']),
  exclusionReason: z.string().optional(),
  /** Index range into the run's sample store. */
  sampleRange: z.tuple([z.number().int(), z.number().int()]).optional(),
});
export type Trial = z.infer<typeof Trial>;

export const RunRecord = z.object({
  runId: z.string(),
  experiment: z.object({ id: z.string(), version: z.string(), manifestHash: z.string() }),
  station: z.object({ stationId: z.string(), configurationHash: z.string(), boardId: z.string(), firmware: z.string() }),
  source: SourceKind,
  createdAt: z.string(),
  calibrations: z.array(z.string()).default([]),
  trials: z.array(Trial),
  analysisVersion: z.string(),
  /** Derived outputs keyed by node id, recomputable from raw samples. */
  derived: z.record(z.unknown()).default({}),
  quality: z.object({ samples: z.number().int(), gaps: z.number().int(), invalid: z.number().int(), observedRateHz: z.number().optional() }).optional(),
  annotations: z.array(Annotation).default([]),
  /** Revisions are appended; originals are never edited. */
  revisions: z.array(z.object({ at: z.string(), note: z.string() })).default([]),
  state: z.enum(['recording', 'completed', 'interrupted']),
});
export type RunRecord = z.infer<typeof RunRecord>;

// ---------------------------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------------------------

export const LibraryEntry = z.object({
  id: z.string(),
  version: z.string(),
  title: z.string(),
  summary: z.string(),
  family: z.string(),
  question: z.string(),
  mode: z.string(),
  durationMin: z.number().optional(),
  requires: z.array(z.string()),
  validation: ValidationStatus,
  hardwareTested: z.boolean(),
  authors: z.array(z.string()),
  license: z.string(),
  parent: z.string().optional(),
  packageHash: z.string(),
  /** Canonical manifest hash (status excluded), so a client can tell the manifest it fetched is the one indexed. */
  manifestHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  /** Relative URL of the packed archive / manifest in the hosted catalog. */
  href: z.string(),
  sharing: z.enum(['public', 'school', 'private']).default('public'),
});
export type LibraryEntry = z.infer<typeof LibraryEntry>;

// ---------------------------------------------------------------------------------------------
// Local bridge WebSocket protocol (ws://127.0.0.1:8787). Bridge -> app messages; app -> bridge commands.
// ---------------------------------------------------------------------------------------------

export const BridgeMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), bridgeVersion: z.string(), protocol: z.string(), station: StationProfile.nullable() }),
  z.object({ type: z.literal('status'), state: StationState, detail: z.string().optional(), observedRateHz: z.record(z.number()).optional() }),
  z.object({ type: z.literal('samples'), samples: z.array(Sample) }),
  z.object({ type: z.literal('log'), level: z.enum(['info', 'warn', 'error']), message: z.string() }),
]);
export type BridgeMessage = z.infer<typeof BridgeMessage>;

/** The longest line the labbase firmware reads; it cuts the rest (the Atech SDK's main.cpp, atechPollAction). */
export const FIRMWARE_LINE_MAX = 4096;
/** The longest fx value whose action line, `{"action":"fx","value":"..."}`, fits that line. */
export const FX_MAX_CHARS = FIRMWARE_LINE_MAX - JSON.stringify({ action: 'fx', value: '' }).length;
/**
 * The labbase speaker's sound effects, in the firmware's order (project.yaml `lab_sfx_names`; fx token
 * `s<name>[,l=<0..100>][,s=<0..100>]`, l the level, s the size). A `once` effect plays one sound each time it is sent;
 * a `level` effect keeps sounding at the level last sent, until l=0.
 */
export const BOARD_SOUNDS = {
  drip: 'once',
  splash: 'once',
  pop: 'once',
  clink: 'once',
  thud: 'once',
  whoosh: 'once',
  pour: 'level',
  bubble: 'level',
  fizz: 'level',
  hiss: 'level',
  crackle: 'level',
  flame: 'level',
  scrape: 'level',
} as const;
export type BoardSound = keyof typeof BOARD_SOUNDS;

export const BridgeCommand = z.discriminatedUnion('type', [
  z.object({ type: z.literal('describe') }),
  z.object({ type: z.literal('start'), runId: z.string(), channels: z.array(z.string()) }),
  z.object({ type: z.literal('stop'), runId: z.string() }),
  /** Only bounded, allowlisted feedback actions (e.g. LED state). Never arbitrary firmware. */
  z.object({ type: z.literal('indicate'), state: z.enum(['ready', 'recording', 'done', 'off']) }),
  /** Light every pixel of the station's neopixel module with one colour. The bridge allows about 20 a second and keeps the newest. */
  z.object({ type: z.literal('led'), r: z.number().int().min(0).max(255), g: z.number().int().min(0).max(255), b: z.number().int().min(0).max(255) }),
  /**
   * One output frame for the labbase firmware (firmware/labbase): ';'-separated tokens (light grid, motor,
   * tone, volume, ring, button lights, small screen text, picture and events, depth-picture switch). The bridge checks every token against
   * the allowlisted grammar and forwards it as the board's `fx` action only when a labbase station is on.
   */
  z.object({ type: z.literal('fx'), value: z.string().max(FX_MAX_CHARS) }),
]);
export type BridgeCommand = z.infer<typeof BridgeCommand>;
