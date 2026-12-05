import type { EvidenceClass, GridValue, QualityFlag, QuantityKind, SceneBinding } from '@together/protocol';
import type { Pose, Transform, Vec3 } from './math';

/**
 * Coordinate conventions (all templates):
 * - Units are metres, angles radians, unless a unit string says otherwise.
 * - Frames are right-handed with +y up.
 * - `apparatus`: origin on the bench surface directly below the sensor window; +z is the horizontal
 *   sensor boresight (pointing away from the board, towards the target); +y up; +x = y × z, which is
 *   to the sensor's left when looking out along the boresight. Every node transform is in this frame.
 * - `sensor`: origin at the centre of the sensor window; +z along the boresight; +y towards the top
 *   edge of the board. A range reading r places a point at r along a zone ray in this frame.
 * Templates may add frames (e.g. `track`, `swing-plane`); each is documented in `frames`.
 */
export interface FrameDef {
  id: string;
  description: string;
  /** Pose of this frame in the apparatus frame. */
  pose: Pose;
}

export interface FieldOfView {
  horizontalRad: number;
  verticalRad: number;
  /** Documented diagonal; kept as published rather than derived from the two axes. */
  diagonalRad: number;
  maxRangeM: number;
  /** Zone grid the field of view is divided into. */
  rows: number;
  cols: number;
  status: 'documented-uncalibrated' | 'calibrated';
  source: string;
}

export type NodeKind =
  | 'bench' | 'board' | 'sensor' | 'frustum' | 'zone-rays' | 'zone-points' | 'target-plane'
  | 'stand' | 'pivot' | 'string' | 'bob' | 'ghost-string' | 'ghost-bob' | 'trace'
  | 'track' | 'target' | 'range-ray' | 'arrow'
  | 'backstop' | 'detection' | 'rail' | 'reference' | 'samples' | 'spread';

export type ParamValue = number | string | boolean;

export interface SceneNodeDef {
  id: string;
  label: string;
  kind: NodeKind;
  /** Design pose in the apparatus frame. Dynamic nodes never fall back to it when data is missing. */
  rest: Transform;
  /** Geometry and display parameters (metres / radians). */
  params: Record<string, ParamValue>;
  /** Evidence class of a static node, or the class a dynamic node is designed to carry. */
  evidence: EvidenceClass;
  /** True when the node's pose or content comes from bound data. */
  dynamic: boolean;
  /** Bindable targets this node depends on. */
  drivenBy: string[];
  description: string;
  /** Precomputed content for static nodes (e.g. nominal zone rays). */
  data?: NodeData;
}

export type TargetShape = 'scalar' | 'grid' | 'series';

export interface BindableTarget {
  id: string;
  /** Other accepted spellings, e.g. "lattice.zones" for "zones". */
  aliases: string[];
  label: string;
  quantity: QuantityKind;
  /** Canonical unit; bound values are converted into it. */
  unit: string;
  shape: TargetShape;
  /** Required frame, or null when the quantity is frame-free (e.g. a length of string). */
  frame: string | null;
  allowedEvidence: EvidenceClass[];
  /** Nodes this target drives. */
  nodes: string[];
  description: string;
  /**
   * A set-up quantity that holds until changed (e.g. a manually measured string length).
   * Staleness does not apply; missing or invalid values are still gaps.
   */
  persistent?: boolean;
}

export interface AnnotationAnchor {
  id: string;
  node: string;
  /** Offset from the node origin, apparatus frame, metres. */
  offset: Vec3;
  label: string;
}

export interface CameraPreset {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  fovDeg: number;
}

export interface SceneTemplate {
  id: 'tof-lattice' | 'pendulum' | 'linear-track' | 'sensor-bench';
  title: string;
  description: string;
  frames: FrameDef[];
  /** Pose of the sensor frame in the apparatus frame. */
  sensorPose: Pose;
  fov: FieldOfView;
  nodes: SceneNodeDef[];
  targets: BindableTarget[];
  anchors: AnnotationAnchor[];
  camera: CameraPreset;
  /** Template-specific mapping from target values to dynamic node states. Pure. */
  resolve: TemplateResolver;
}

// ---------------------------------------------------------------------------------------------
// Inputs to resolveFrame
// ---------------------------------------------------------------------------------------------

export interface TimedValue {
  t: number;
  /** null = invalid/no reading. Grids may contain null zones. */
  value: number | GridValue | null;
  quality?: QualityFlag[];
}

/** Recorded or live samples for one source, sorted by ascending t (seconds). */
export interface SeriesTrack {
  kind: 'series';
  unit: string;
  samples: TimedValue[];
  /** Overrides ResolveOptions.staleAfterS for this source. */
  staleAfterS?: number;
}

/** A continuous model curve (only acceptable for predicted or illustrative bindings). */
export interface FunctionTrack {
  kind: 'function';
  unit: string;
  evaluate: (t: number) => number | null;
}

export type SourceTrack = SeriesTrack | FunctionTrack;

/** Values keyed by binding.source, e.g. "channel:tof.zones". */
export type SceneValues = Record<string, SourceTrack>;

export interface ResolveOptions {
  /** A sample older than this (seconds) is stale and shown as a gap. Default 0.5. */
  staleAfterS?: number;
  /** Allow interpolation between two bracketing valid samples, flagged interpolated-for-display. Default false. */
  interpolateForDisplay?: boolean;
  /** Maximum bracket width for display interpolation (seconds). Default 0.25. */
  maxInterpolationSpanS?: number;
  /** History length for series targets (seconds). Default 10. */
  traceWindowS?: number;
}

// ---------------------------------------------------------------------------------------------
// Output: SceneState (plain data)
// ---------------------------------------------------------------------------------------------

export type GapReason =
  | 'no-source' | 'missing' | 'stale' | 'invalid' | 'wrong-shape' | 'unit-error'
  | 'function-source-not-allowed' | 'out-of-geometry' | 'depends-on-gap';

export interface TracePoint {
  t: number;
  position: Vec3;
}

export interface ZonePoint {
  index: number;
  row: number;
  col: number;
  point: Vec3;
}

/** One discrete sample placed in space. A null value is a gap or an invalid reading and is never bridged. */
export interface SamplePoint {
  t: number;
  /** Value in the target's canonical unit, or null. */
  v: number | null;
  /** Position in the apparatus frame, or null for a gap. */
  point: Vec3 | null;
}

/** Robust summary of a window of readings (derived). All lengths in the target unit. */
export interface SampleStats {
  n: number;
  invalid: number;
  median: number | null;
  /** Median absolute deviation from the median. */
  mad: number | null;
  min: number | null;
  max: number | null;
  /** Window the statistics cover, seconds. */
  windowS: number;
}

export type NodeData =
  | { type: 'rays'; origin: Vec3; directions: Vec3[]; lengthM: number; calibrated: boolean }
  | { type: 'samples'; samples: SamplePoint[] }
  | { type: 'stats'; stats: SampleStats; unit: string }
  | { type: 'points'; points: ZonePoint[]; emptyZones: number[]; calibrated: boolean }
  | { type: 'polyline'; segments: TracePoint[][] }
  | { type: 'segment'; from: Vec3; to: Vec3 }
  | { type: 'arrow'; origin: Vec3; vector: Vec3 };

export type NodeStatus = 'static' | 'ok' | 'gap' | 'unbound' | 'invalid';

export interface NodeState {
  id: string;
  kind: NodeKind;
  status: NodeStatus;
  /** Draw the object itself. False for gaps: show a gap marker at the anchor instead. */
  visible: boolean;
  /** True only when the node reflects current, valid data (or is static geometry). */
  valid: boolean;
  /** Null whenever the pose is unknown; never the last known pose. */
  transform: Transform | null;
  evidence: EvidenceClass;
  /** True when any input was interpolated for display. */
  interpolated: boolean;
  quality: QualityFlag[];
  reason?: GapReason;
  params: Record<string, ParamValue>;
  data?: NodeData;
}

export type TargetStatus = 'ok' | 'gap' | 'unbound' | 'invalid-binding';

export interface TargetState {
  id: string;
  status: TargetStatus;
  reason?: GapReason;
  binding?: SceneBinding;
  evidence?: EvidenceClass;
  /** Canonical target unit. */
  unit: string;
  /** Current value in the canonical unit (scalar and grid targets). */
  value?: number | GridValue;
  /**
   * Windowed history for series targets; null marks a gap and is never bridged. `gap: true` marks a break
   * inserted where samples are missing (not a reading); a null without it is an invalid reading.
   */
  series?: Array<{ t: number; v: number | null; gap?: true }>;
  sampleT?: number;
  ageS?: number;
  interpolated: boolean;
  quality: QualityFlag[];
  issues: BindingIssue[];
}

export interface SceneState {
  templateId: string;
  t: number;
  nodes: Record<string, NodeState>;
  targets: Record<string, TargetState>;
  issues: BindingIssue[];
}

export interface ResolveContext {
  template: SceneTemplate;
  t: number;
  targets: Record<string, TargetState>;
  options: Required<ResolveOptions>;
}

/** Returns states for dynamic nodes; nodes it omits are reported as unbound. */
export type TemplateResolver = (ctx: ResolveContext) => Record<string, NodeState>;

// ---------------------------------------------------------------------------------------------
// Binding validation
// ---------------------------------------------------------------------------------------------

export type BindingIssueCode =
  | 'UNKNOWN_TARGET' | 'UNKNOWN_UNIT' | 'DIMENSION_MISMATCH' | 'FRAME_MISMATCH' | 'FRAME_ASSUMED'
  | 'EVIDENCE_NOT_ALLOWED' | 'EVIDENCE_SOURCE_CONFLICT' | 'UNKNOWN_SOURCE' | 'DUPLICATE_TARGET';

export interface BindingIssue {
  severity: 'error' | 'warning';
  code: BindingIssueCode;
  target: string;
  message: string;
}

export interface BindingValidation {
  ok: boolean;
  /** Resolved template target id (aliases mapped). */
  targetId?: string;
  issues: BindingIssue[];
}
