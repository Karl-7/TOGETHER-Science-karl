// Interactive visual labs, one per experiment. Every lesson opens straight into a finished, animated
// lab that runs on its own; a connected instrument is an optional upgrade, never a requirement.
import type { ComponentType, LazyExoticComponent } from 'react';

export type SimSubject = 'Motion' | 'Waves & time' | 'Sensing' | 'Air & heat';

export interface SimSample {
  t: number;
  quantity: string;
  value: number;
  unit: string;
}

export interface SimProps {
  /** Called with each simulated reading, so a lab can record and save it like any other source. */
  onSample?(s: SimSample): void;
  /** Smaller layout for embedding beside other content. */
  compact?: boolean;
}

export interface SimEntry {
  /** Experiment id, the folder name under experiments/. */
  id: string;
  /** Plain one-line title a 13-year-old understands. */
  title: string;
  subject: SimSubject;
  ages: string;
  minutes: number;
  Lab: LazyExoticComponent<ComponentType<SimProps>>;
  /** Tiny looping animation for the gallery card. Must be cheap; pauses when `playing` is false. */
  Thumb: ComponentType<{ playing: boolean }>;
}

/** Filled in by each lab folder (apps/web/src/sims/<id>/entry.ts) and listed here. */
export const SIMS: Record<string, SimEntry> = {};

export const SIM_ORDER: string[] = [];
