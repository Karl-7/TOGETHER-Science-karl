// The student's place in an experiment, kept in this browser so a return visit resumes instead of
// starting over: prediction, trial set-up, recorded trials, explanation and what was saved.
import type { LabTrial, Prediction } from './notebook';
import type { SavedRef } from './persist';

export interface LabSession {
  v: 1;
  sessionId: string;
  experimentId: string;
  version: string;
  updatedAt: string;
  prediction: Prediction | null;
  inputs: Record<string, string>;
  explanation: string;
  trials: LabTrial[];
  saved: SavedRef[];
}

const KEY = (id: string) => `together.lab.session.${id}`;
const LAST = 'together.lab.last';
/** Keep stored sessions well inside the storage quota. */
const MAX_SAMPLES = 20_000;

export function newSessionId(): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `lab-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${rnd}`;
}

export function emptySession(experimentId: string, version: string): LabSession {
  return { v: 1, sessionId: newSessionId(), experimentId, version, updatedAt: new Date().toISOString(), prediction: null, inputs: {}, explanation: '', trials: [], saved: [] };
}

export function readSession(experimentId: string, version: string): LabSession | null {
  try {
    const raw = localStorage.getItem(KEY(experimentId));
    if (!raw) return null;
    const s = JSON.parse(raw) as LabSession;
    // A different version of the experiment starts fresh: old trials stay attached to their own version.
    if (s?.v !== 1 || s.experimentId !== experimentId || s.version !== version || !Array.isArray(s.trials)) return null;
    return s;
  } catch { return null; }
}

export function writeSession(s: LabSession): boolean {
  try {
    let total = 0;
    const trials = s.trials.map((t) => {
      total += t.samples.length;
      return { ...t, samples: total > MAX_SAMPLES ? [] : t.samples.map(({ raw: _raw, ...rest }) => rest), derived: {} };
    });
    localStorage.setItem(KEY(s.experimentId), JSON.stringify({ ...s, trials, updatedAt: new Date().toISOString() }));
    localStorage.setItem(LAST, s.experimentId);
    return true;
  } catch { return false; }
}

export function clearSession(experimentId: string) {
  try { localStorage.removeItem(KEY(experimentId)); } catch { /* storage unavailable */ }
}

export function lastExperiment(): string | null {
  try { return localStorage.getItem(LAST); } catch { return null; }
}

/** True when the session holds something worth resuming. */
export const hasProgress = (s: LabSession | null) => !!s && (s.trials.length > 0 || !!s.prediction || s.saved.length > 0);
