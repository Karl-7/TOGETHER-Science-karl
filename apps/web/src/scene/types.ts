// View-side types for the Reality Engine renderers. Scene state itself comes from @together/scene
// (resolveFrame); renderers only draw it.
import type { EvidenceClass } from '@together/protocol';
import type { SceneState, SceneTemplate } from '@together/scene';

export type TemplateId = SceneTemplate['id'];
export type { SceneState };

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
  | { kind: 'zone'; index: number; row: number; col: number; rangeMm: number | null; t?: number; valid: boolean }
  | { kind: 'apparatus'; id: string };

export interface LayerDef {
  id: string;
  label: string;
  evidence: EvidenceClass;
}

export type LayerVisibility = Record<string, boolean>;
