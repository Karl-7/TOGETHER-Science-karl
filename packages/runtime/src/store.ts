import type { RunRecord, Sample } from '@together/protocol';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface RunSummary {
  runId: string;
  experimentId: string;
  experimentVersion: string;
  source: RunRecord['source'];
  createdAt: string;
  state: RunRecord['state'];
  trials: number;
}

/**
 * Persistence for runs. Samples are append-only: `appendSamples` writes at an explicit index and a
 * store must refuse to overwrite an index that already exists.
 */
export interface RunStore {
  putRun(run: RunRecord): Promise<void>;
  appendSamples(runId: string, fromIndex: number, samples: Sample[]): Promise<void>;
  getRun(runId: string): Promise<RunRecord | undefined>;
  getSamples(runId: string, range?: [number, number]): Promise<Sample[]>;
  listRuns(): Promise<RunSummary[]>;
}

export function summarize(run: RunRecord): RunSummary {
  return {
    runId: run.runId, experimentId: run.experiment.id, experimentVersion: run.experiment.version,
    source: run.source, createdAt: run.createdAt, state: run.state, trials: run.trials.length,
  };
}

export class MemoryRunStore implements RunStore {
  private runs = new Map<string, RunRecord>();
  private samples = new Map<string, Sample[]>();

  async putRun(run: RunRecord): Promise<void> {
    this.runs.set(run.runId, structuredClone(run));
  }

  async appendSamples(runId: string, fromIndex: number, samples: Sample[]): Promise<void> {
    const arr = this.samples.get(runId) ?? [];
    if (fromIndex !== arr.length) throw new Error(`Append at ${fromIndex} but run ${runId} has ${arr.length} samples.`);
    arr.push(...samples.map((s) => structuredClone(s)));
    this.samples.set(runId, arr);
  }

  async getRun(runId: string): Promise<RunRecord | undefined> {
    const r = this.runs.get(runId);
    return r ? structuredClone(r) : undefined;
  }

  async getSamples(runId: string, range?: [number, number]): Promise<Sample[]> {
    const arr = this.samples.get(runId) ?? [];
    return structuredClone(range ? arr.slice(range[0], range[1]) : arr);
  }

  async listRuns(): Promise<RunSummary[]> {
    return [...this.runs.values()].map(summarize).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

interface RunDB extends DBSchema {
  runs: { key: string; value: RunRecord };
  samples: { key: [string, number]; value: { runId: string; i: number; sample: Sample } };
}

/** Browser store on IndexedDB. Samples are keyed [runId, index] and added with `add` (never `put`). */
export class IndexedDbRunStore implements RunStore {
  private db: Promise<IDBPDatabase<RunDB>> | undefined;
  constructor(private readonly name = 'together-runs') {}

  static isSupported(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  private open(): Promise<IDBPDatabase<RunDB>> {
    return (this.db ??= openDB<RunDB>(this.name, 1, {
      upgrade(db) {
        db.createObjectStore('runs', { keyPath: 'runId' });
        db.createObjectStore('samples', { keyPath: ['runId', 'i'] });
      },
    }));
  }

  async putRun(run: RunRecord): Promise<void> {
    await (await this.open()).put('runs', run);
  }

  async appendSamples(runId: string, fromIndex: number, samples: Sample[]): Promise<void> {
    const db = await this.open();
    const tx = db.transaction('samples', 'readwrite');
    await Promise.all([...samples.map((sample, k) => tx.store.add({ runId, i: fromIndex + k, sample })), tx.done]);
  }

  async getRun(runId: string): Promise<RunRecord | undefined> {
    return (await this.open()).get('runs', runId);
  }

  async getSamples(runId: string, range?: [number, number]): Promise<Sample[]> {
    const lo = range?.[0] ?? 0;
    const hi = range?.[1] ?? Number.MAX_SAFE_INTEGER;
    if (hi <= lo) return [];
    const rows = await (await this.open()).getAll('samples', IDBKeyRange.bound([runId, lo], [runId, hi], false, true));
    return rows.map((r) => r.sample);
  }

  async listRuns(): Promise<RunSummary[]> {
    const runs = await (await this.open()).getAll('runs');
    return runs.map(summarize).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
