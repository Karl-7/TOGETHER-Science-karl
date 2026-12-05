// View-side types for the Reality Engine renderers. Scene state itself comes from @together/scene
// (resolveFrame); renderers only draw it.
import type { EvidenceClass } from '@together/protocol';
import type { SceneState, SceneTemplate } from '@together/scene';

export type TemplateId = SceneTemplate['id'];
export type { SceneState };

/** A condition retained for comparison on the repeatability bench (e.g. the previous ruler distance). */
export interface BenchComparison {
  id: string;
  /** Short label, e.g. "Previous" or "Trial 2". */
  label: string;
  /** Ruler distance of that condition, mm (null if none was entered). */
  referenceMm: number | null;
  /** Its readings, mm. Invalid readings are null and are counted, never drawn as values. */
  readingsMm: Array<number | null>;
}

/**
 * Analysis results the scene can show beside the resolved frame. They come from the experiment's
 * analysis graph (e.g. threshold_events, period_estimate, model_eval); the renderers never compute them.
 */
export interface SceneExtras {
  /** Pass event times in seconds; drawn up to the current time. */
  passes?: number[];
  passesEvidence?: EvidenceClass;
  /** Period estimated from the measured passes (derived). */
  measuredPeriodS?: number | null;
  /** Period predicted by the model (predicted). */
  predictedPeriodS?: number | null;
  /** Shared time origin of the model and the time ring (s). */
  modelT0?: number;
  /** Recent target positions along the track, metres; drawn as a trail. */
  trailM?: number[];
  trailEvidence?: EvidenceClass;
  /** Earlier conditions kept on the repeatability bench for comparison. */
  comparison?: BenchComparison[];
}

export interface ApparatusInfo {
  id: string;
  label: string;
  measures: string;
  unit: string;
  range?: string;
  calibration: 'calibrated' | 'uncalibrated' | 'not-required' | 'unknown';
  calibrationRef?: string;
  note?: string;
}

export type SceneSelection =
  | {
      kind: 'zone';
      index: number;
      row: number;
      col: number;
      /** Raw reading, mm, or null when the zone has no valid return. */
      rangeMm: number | null;
      /** Time of the frame the reading came from, s. */
      t?: number;
      valid: boolean;
      /** Nominal zone ray in the sensor frame: azimuth (+ to the sensor's left) and elevation, degrees. */
      ray?: { azimuthDeg: number; elevationDeg: number };
      /** Derived point (apparatus frame, mm) under the nominal zone model, when valid. */
      pointMm?: [number, number, number];
      /** True when the zone values are the labelled virtual demonstration, not measurements. */
      virtual?: boolean;
    }
  | { kind: 'sample'; target: string; t: number; valueMm: number | null }
  | { kind: 'apparatus'; id: string };

export interface LayerDef {
  id: string;
  label: string;
  evidence: EvidenceClass;
  /** Short assumption or caveat shown with the layer (e.g. "nominal zone directions"). */
  note?: string;
  /** Off unless the user turns it on (explanatory layers). */
  defaultOff?: boolean;
}

export type LayerVisibility = Record<string, boolean>;

/** How fresh the data behind the scene is. A disconnected scene freezes and visibly ages. */
export interface SceneFreshness {
  state: 'live' | 'paused' | 'disconnected' | 'replay' | 'idle';
  /** Seconds since the newest sample shown, when known. */
  ageS?: number;
}

export type QualityTier = 'high' | 'medium' | 'low';
