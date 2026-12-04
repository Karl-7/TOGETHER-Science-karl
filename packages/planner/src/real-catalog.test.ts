import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ModuleDescriptor, type ExperimentManifest } from '@together/protocol';
import { parseManifest } from '@together/compiler';
import { coverage, marginalImpact, marginalUnlocks } from './index.js';

const root = new URL('../../../', import.meta.url);
const registry: ModuleDescriptor[] = readdirSync(new URL('registry/modules/', root))
  .filter((f) => f.endsWith('.json'))
  .map((f) => ModuleDescriptor.parse(JSON.parse(readFileSync(new URL(`registry/modules/${f}`, root), 'utf8'))));

function loadExperiment(id: string): ExperimentManifest {
  const r = parseManifest(readFileSync(new URL(`experiments/${id}/experiment.yaml`, root), 'utf8'));
  if (!r.manifest) throw new Error(`${id}: ${r.diagnostics.map((d) => d.message).join('; ')}`);
  return r.manifest;
}

const pendulum = loadExperiment('mechanics.pendulum-period');
const range = pendulum.apparatus.requires.find((r) => r.id === 'range')!;

/** The registry with tof.min_distance at a given documented rate. */
function withMinDistanceRate(rateHz: number): ModuleDescriptor[] {
  return registry.map((m) =>
    m.id !== 'distance_sensor' ? m : { ...m, channels: m.channels.map((c) => (c.id === 'tof.min_distance' ? { ...c, rateHz } : c)) },
  );
}

describe('real catalog, compiler enabled', () => {
  it('an inventory station is treated as owned hardware, not a rehearsal', () => {
    const fast = withMinDistanceRate(range.minRateHz! + 2);
    const [c] = coverage([{ moduleId: 'distance_sensor', count: 1 }], [pendulum], fast);
    expect(c!.compiler).toBeDefined();
    expect(c!.compiler && 'readiness' in c!.compiler ? c!.compiler.readiness : 'error').not.toBe('rehearsal-only');
    expect(c!.readiness).not.toBe('rehearsal-only');
  });

  it('adding distance_sensor to an empty inventory unlocks the pendulum when the rate suffices', () => {
    const fast = withMinDistanceRate(range.minRateHz! + 2);
    expect(marginalUnlocks([], 'distance_sensor', [pendulum], fast).map((u) => u.experimentId)).toEqual(['mechanics.pendulum-period']);
  });

  it('on stock firmware (2 Hz) the pendulum stays blocked with an explicit firmware reason', () => {
    const stock = withMinDistanceRate(2);
    const impact = marginalImpact([], 'distance_sensor', [pendulum], stock);
    expect(impact.unlocked).toEqual([]);
    expect(impact.stillBlocked).toHaveLength(1);
    expect(impact.stillBlocked[0]!.reasons.join(' ')).toMatch(/rate too low: needs streaming firmware/i);
    const [c] = coverage([{ moduleId: 'distance_sensor', count: 1 }], [pendulum], stock);
    expect(c!.missing[0]!.missing).toMatchObject({ reason: 'rate-too-low', providers: ['distance_sensor'] });
  });

  it('follows whatever rate the registry on disk documents', () => {
    const documented = registry.find((m) => m.id === 'distance_sensor')!.channels.find((c) => c.id === 'tof.min_distance')!.rateHz;
    const impact = marginalImpact([], 'distance_sensor', [pendulum], registry);
    if (documented !== undefined && documented < range.minRateHz!) {
      expect(impact.stillBlocked[0]!.reasons.join(' ')).toMatch(/needs streaming firmware/);
    } else {
      expect(impact.unlocked.map((u) => u.experimentId)).toEqual(['mechanics.pendulum-period']);
    }
  });
});
