import { describe, expect, it } from 'vitest';
import type { GridValue, Sample } from '@together/protocol';
import { buildProfile, RecordedAdapter } from '@together/runtime';
import {
  DEFAULT_SCENE, MODEL, ZONE_DIRECTIONS, dipThresholdMm, pendulumPeriod, periodFromDips, simulateFrame,
  smallAnglePeriod, type BenchScene,
} from './model';
import { frameSamples, isVirtualProfile, toFixtureNdjson, VirtualStationAdapter, virtualProfile } from './VirtualStationAdapter';

const quiet = (s: Partial<BenchScene>): BenchScene => ({ ...structuredClone(DEFAULT_SCENE), noise: false, objects: [], ...s });
const centre = 3 * 8 + 3; // a zone just left of and above the boresight

describe('forward model', () => {
  it('reads a wall along each zone ray (radial range)', () => {
    const f = simulateFrame(quiet({ wallM: 1.0 }), 0);
    const d = ZONE_DIRECTIONS[centre]!;
    expect(f.zones[centre]).toBe(Math.round(1000 / d[2]));
  });

  it('marks zones with nothing within 4 m as null and keeps table hits', () => {
    const f = simulateFrame(quiet({ wallM: 6 }), 0);
    expect(f.zones.slice(0, 32).every((v) => v === null)).toBe(true); // upper half sees nothing
    expect(f.zones[7 * 8 + 3]).toBeGreaterThan(0); // bottom row sees the table
    expect(f.minMm).toBe(Math.min(...f.zones.filter((v): v is number => v !== null)));
  });

  it('returns no minimum when every zone is invalid', () => {
    const f = simulateFrame(quiet({ wallM: 6, sensorHeightM: 3 }), 0);
    expect(f.zones.every((v) => v === null)).toBe(true);
    expect(f.minMm).toBeNull();
  });

  it('a box in front shortens the centre zones and the minimum', () => {
    const box = quiet({ objects: [{ id: 'b', kind: 'box', position: [0, 0.25, 0.4] }] });
    const f = simulateFrame(box, 0);
    // No zone looks exactly along the boresight: the nearest reading is the face depth over the inner zones' cosine.
    const near = Math.round(((0.4 - MODEL.size.box[2] / 2) * 1000) / ZONE_DIRECTIONS[centre]![2]);
    expect(f.minMm).toBe(near);
    expect(f.zones[centre]! / 1000).toBeCloseTo((0.4 - 0.06) / ZONE_DIRECTIONS[centre]![2], 2);
    expect(f.zones[0]).toBe(Math.round(1500 / ZONE_DIRECTIONS[0]![2])); // corner zone still sees the wall
  });

  it('noise is reproducible from the seed and roughly the documented scale', () => {
    const s = { ...quiet({ wallM: 1.0 }), noise: true };
    expect(simulateFrame(s, 0, 7).zones).toEqual(simulateFrame(s, 0, 7).zones);
    const errs = Array.from({ length: 400 }, (_, k) => simulateFrame(s, 0, k).zones[centre]! - Math.round(1000 / ZONE_DIRECTIONS[centre]![2]));
    const sd = Math.sqrt(errs.reduce((a, e) => a + e * e, 0) / errs.length);
    expect(sd).toBeGreaterThan(10);
    expect(sd).toBeLessThan(18); // σ = 4 + 1 % of ~1.01 m ≈ 14 mm
  });
});

describe('pendulum', () => {
  it('uses the finite-amplitude correction', () => {
    expect(smallAnglePeriod(0.4)).toBeCloseTo(1.2681, 3);
    const th = (20 * Math.PI) / 180;
    expect(pendulumPeriod(0.4, 20) / smallAnglePeriod(0.4)).toBeCloseTo(1 + (th * th) / 16, 10);
  });

  it('produces range dips at the model period', () => {
    const scene = quiet({ mode: 'pendulum', noise: true, pendulum: { lengthM: 0.6, amplitudeDeg: 20, bobDistanceM: 0.08, backstopGapM: 0.32 } });
    const samples = Array.from({ length: 30 * MODEL.rateHz }, (_, k) => frameSamples(scene, k)).flat().filter((s) => s.channelId === 'tof.min_distance');
    const est = periodFromDips(samples.map((s) => s.t), samples.map((s) => s.value as number), dipThresholdMm(scene.pendulum));
    expect(est).not.toBeNull();
    expect(est!.periodS).toBeCloseTo(pendulumPeriod(0.6, 20), 1);
    expect(Math.abs(est!.periodS - pendulumPeriod(0.6, 20)) / pendulumPeriod(0.6, 20)).toBeLessThan(0.01);
    expect(Math.max(...samples.map((s) => s.value as number))).toBeLessThan(450); // reads the backstop between dips
  });
});

describe('VirtualStationAdapter', () => {
  it('labels every sample synthetic-fixture and emits both channels at 15 Hz', async () => {
    let clock = 0;
    const a = new VirtualStationAdapter({ scene: quiet({ wallM: 1 }), now: () => clock });
    const got: Sample[] = [];
    a.onSamples((s) => got.push(...s));
    await a.connect();
    expect(a.status.state).toBe('ready');
    clock = 1000;
    a.tick();
    await a.close();
    expect(got.length).toBe(2 * (MODEL.rateHz + 1));
    expect(got.every((s) => s.source === 'synthetic-fixture' && s.clockDomain === 'fixture')).toBe(true);
    expect((got.find((s) => s.channelId === 'tof.zones')!.value as GridValue).values).toHaveLength(64);
  });

  it('can never share a configuration with a physical station', () => {
    const v = virtualProfile();
    const physical = buildProfile({ stationId: 'virtual-bench', label: 'x', transport: 'synthetic', channels: v.channels });
    expect(v.transport).toBe('synthetic');
    expect(v.configurationHash).not.toBe(physical.configurationHash);
    expect(isVirtualProfile(v)).toBe(true);
    expect(isVirtualProfile(physical)).toBe(false);
  });

  it('setCondition restarts the swing with the new length', async () => {
    let clock = 0;
    const a = new VirtualStationAdapter({ scene: quiet({}), now: () => clock });
    await a.connect();
    clock = 5000;
    a.setCondition(0.8);
    expect(a.bench.mode).toBe('pendulum');
    expect(a.bench.pendulum.lengthM).toBe(0.8);
    expect(a.swingTime()).toBeCloseTo(0, 6);
    await a.close();
  });

  it('exports a fixture that replays as rehearsal data', () => {
    const scene = quiet({ wallM: 1 });
    const text = toFixtureNdjson([0, 1, 2].flatMap((k) => frameSamples(scene, k)), scene);
    const r = new RecordedAdapter(text);
    expect(r.source).toBe('synthetic-fixture');
  });
});
