// End-to-end check of the static-target experiments: their analysis graphs must run on their own rehearsal
// fixtures through the real compiler and runtime, and recover the offset and spread built into the fixtures.
// The fixtures are synthetic and labelled so; this checks the analysis, not the sensor.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@together/compiler';
import { readManifest } from '@together/library';
import type { ExperimentManifest, ModuleDescriptor, Sample, Trial } from '@together/protocol';
import { buildKeyMapping, executeAnalysis, normalizeAtechPacket } from '@together/runtime';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const registry: ModuleDescriptor[] = readdirSync(join(root, 'registry', 'modules'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(root, 'registry', 'modules', f), 'utf8')) as ModuleDescriptor);
const mapping = buildKeyMapping(registry);

function loadManifest(id: string): ExperimentManifest {
  const dir = join(root, 'experiments', id);
  const files: Record<string, Uint8Array> = { 'experiment.yaml': readFileSync(join(dir, 'experiment.yaml')) };
  const { manifest, diagnostics } = readManifest(files);
  if (!manifest) throw new Error(`${id}: ${diagnostics.map((d) => d.message).join('; ')}`);
  return manifest;
}

interface FixtureHeader { truth?: Record<string, number>; params?: Record<string, number>; source?: string }

/** Read a fixture into samples, keeping its header (the synthetic truth) separate. */
function loadFixture(path: string, offset: number): { header: FixtureHeader; samples: Sample[] } {
  let header: FixtureHeader = {};
  const samples: Sample[] = [];
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as { host_t: number; seq: number; packet: { type: string; payload: FixtureHeader } };
    if (row.packet.type === 'fixture-header') { header = row.packet.payload; continue; }
    samples.push(...normalizeAtechPacket(row.packet, {
      stationId: 'fixture', source: 'synthetic-fixture', t: offset + row.host_t, clockDomain: 'host-monotonic', seq: row.seq, mapping,
    }));
  }
  return { header, samples };
}

/** One trial per fixture file, its condition values taken from the fixture's stated truth. */
function runOnFixtures(id: string, condition: (h: FixtureHeader) => Record<string, number>) {
  const manifest = loadManifest(id);
  const report = compile(manifest, { registry });
  const dir = join(root, 'experiments', id, 'fixtures');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ndjson')).sort();
  const samples: Sample[] = [];
  const trials: Trial[] = [];
  const headers: FixtureHeader[] = [];
  files.forEach((f, i) => {
    const { header, samples: s } = loadFixture(join(dir, f), i * 1000);
    expect(header.source, f).toBe('synthetic-fixture');
    headers.push(header);
    const start = samples.length;
    samples.push(...s);
    trials.push({
      id: `t${i + 1}`, index: i + 1, conditions: condition(header), manual: {},
      startedAt: '2026-12-05T08:00:00Z', state: 'completed', sampleRange: [start, samples.length],
    });
  });
  return { manifest, report, headers, trials, result: executeAnalysis(manifest, report, samples, trials) };
}

/** Run once, on first use, so a failure is reported by a test instead of breaking collection. */
function once<T>(f: () => T): () => T {
  let v: T | undefined;
  return () => (v ??= f());
}

type Summary = { n: number; mean: number; sd: number; median: number; mad: number };
type Aggregate = { groups: { conditions: Record<string, number>; mean: number; sd: number; n: number }[] };

describe('engineering.repeatability-vs-distance runs on its rehearsal fixtures', () => {
  const ctx = once(() => runOnFixtures('engineering.repeatability-vs-distance', (h) => ({ true_distance: h.truth!.rulerDistance_mm! })));

  it('compiles and every analysis node produces a value', () => {
    const { report, result } = ctx();
    expect(report.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    for (const [node, out] of Object.entries(result.derived)) {
      expect(out.refusal, `${node}: ${out.refusal?.message}`).toBeUndefined();
      expect(out.value, node).not.toBeNull();
    }
  });

  it('bias per trial is mean reading minus ruler distance and recovers the built-in offset', () => {
    const { headers, trials, result } = ctx();
    const errors = result.derived.error_summary!.byTrial!;
    headers.forEach((h, i) => {
      const s = errors[trials[i]!.id] as Summary;
      // The mean error of n readings lands within 4 standard errors of the bias built into the fixture.
      const noise = h.truth!.noiseSd_mm!;
      expect(s.n).toBeGreaterThanOrEqual(50);
      expect(Math.abs(s.mean - h.truth!.expectedBias_mm!)).toBeLessThan(4 * noise / Math.sqrt(s.n));
      expect(s.sd).toBeGreaterThan(0.5 * noise);
      expect(s.sd).toBeLessThan(1.6 * noise);
    });
  });

  it('out-of-range readings are excluded, never filled', () => {
    const { result } = ctx();
    const warnings = Object.values(result.derived).flatMap((d) => d.warnings).join(' ');
    expect(warnings).toMatch(/invalid or out-of-range/);
  });

  it('aggregates bias and repeatability by ruler distance', () => {
    const { headers, result } = ctx();
    const bias = result.derived.bias_by_distance!.value as Aggregate;
    expect(bias.groups.map((g) => g.conditions.true_distance)).toEqual([...new Set(headers.map((h) => h.truth!.rulerDistance_mm!))].sort((a, b) => a - b));
    for (const g of bias.groups) {
      expect(g.n).toBe(3);
      expect(Math.abs(g.mean - 6)).toBeLessThan(3);
    }
    const spread = result.derived.repeatability_by_distance!.value as Aggregate;
    expect(spread.groups.length).toBe(bias.groups.length);
  });
});

describe('engineering.target-angle runs on its rehearsal fixtures', () => {
  const ctx = once(() => runOnFixtures('engineering.target-angle', (h) => ({ tilt: h.truth!.tilt_deg!, axis_distance: h.truth!.axisDistance_mm! })));

  it('compiles and every analysis node produces a value', () => {
    const { report, result } = ctx();
    expect(report.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    for (const [node, out] of Object.entries(result.derived)) {
      expect(out.refusal, `${node}: ${out.refusal?.message}`).toBeUndefined();
      expect(out.value, node).not.toBeNull();
    }
  });
});

describe('engineering.repeatability-dark-target stays comparable with its parent', () => {
  it('uses the same protocol and analysis graph, so the two runs can be compared', () => {
    const parent = loadManifest('engineering.repeatability-vs-distance');
    const fork = loadManifest('engineering.repeatability-dark-target');
    expect(fork.analysis).toEqual(parent.analysis);
    expect(fork.acquisition).toEqual(parent.acquisition);
    expect(fork.provenance.parent).toMatchObject({ id: parent.id, version: parent.version });
  });
});
