import { describe, expect, it, vi } from 'vitest';
import type { Sample } from '@together/protocol';

vi.mock('../state/station', () => ({
  BRIDGE_URL: 'ws://test',
  useStation: Object.assign(() => ({ link: 'offline' }), { getState: () => ({ start: () => () => undefined, refresh: async () => undefined }) }),
}));
vi.mock('../lab/adapters', () => ({ createAdapter: vi.fn(), webSerialAvailable: () => false }));

import { KitHub, FRESH_MS } from './kitHub';
import { readKit } from './kitRead';
import { resolveConfig, toNormalized, fromNormalized } from './config';
import { Smoother, pourFromTilt, tiltFromPitchRoll } from './smoothing';
import { availableSources, pickSource } from './resolve';
import { deriveKitState } from './useKitStatus';
import { detectPitch } from './pitch';
import { KIND_CONFIG } from './config';

const sample = (channelId: string, value: number, extra: Partial<Sample> = {}): Sample => ({
  stationId: 's', channelId, t: 0, clockDomain: 'host-monotonic', value, unit: '', source: 'physical-live', quality: ['ok'], ...extra,
});

describe('smoothing', () => {
  it('converges to a constant input', () => {
    const s = new Smoother(KIND_CONFIG.distance.smooth);
    let y = 0;
    for (let t = 0; t < 2000; t += 16) y = s.step(0.7, t);
    expect(y).toBeCloseTo(0.7, 3);
  });

  it('removes jitter on a still value', () => {
    const s = new Smoother(KIND_CONFIG.tilt.smooth);
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.06;
    const raw: number[] = [];
    const out: number[] = [];
    for (let t = 0; t < 3000; t += 16) { const x = 0.5 + rnd(); raw.push(x); out.push(s.step(x, t)); }
    const sd = (a: number[]) => { const m = a.reduce((p, c) => p + c, 0) / a.length; return Math.sqrt(a.reduce((p, c) => p + (c - m) ** 2, 0) / a.length); };
    expect(sd(out.slice(60))).toBeLessThan(sd(raw.slice(60)) * 0.5);
  });

  it('follows a fast move quickly', () => {
    const s = new Smoother(KIND_CONFIG.distance.smooth);
    for (let t = 0; t < 500; t += 16) s.step(0, t);
    let y = 0;
    let t = 500;
    while (y < 0.9 && t < 1500) { y = s.step(1, t); t += 16; }
    expect(t - 500).toBeLessThan(300);
  });

  it('envelope attacks faster than it releases', () => {
    const cfg = KIND_CONFIG.sound.smooth;
    const up = new Smoother(cfg);
    up.step(0, 0);
    const a = up.step(1, 40);
    const down = new Smoother(cfg);
    down.step(1, 0);
    const r = 1 - down.step(0, 40);
    expect(a).toBeGreaterThan(r * 2);
  });

  it('is independent of frame rate', () => {
    const run = (dt: number) => { const s = new Smoother(KIND_CONFIG.knob.smooth); s.step(0, 0); let y = 0; for (let t = dt; t <= 200; t += dt) y = s.step(1, t); return y; };
    expect(Math.abs(run(8) - run(25))).toBeLessThan(0.08);
  });
});

describe('pourRate', () => {
  it('is 0 when upright and up to the threshold', () => {
    expect(pourFromTilt(0)).toBe(0);
    expect(pourFromTilt(30)).toBe(0);
    expect(pourFromTilt(NaN)).toBe(0);
  });
  it('rises monotonically and tops out at 1', () => {
    let prev = 0;
    for (let a = 31; a <= 100; a += 3) { const p = pourFromTilt(a); expect(p).toBeGreaterThan(prev); prev = p; }
    expect(pourFromTilt(100)).toBeCloseTo(1, 5);
    expect(pourFromTilt(170)).toBe(1);
  });
  it('is gentle just past the threshold', () => {
    expect(pourFromTilt(40)).toBeLessThan(0.15);
  });
  it('derives tilt from pitch and roll', () => {
    expect(tiltFromPitchRoll(0, 0)).toBeCloseTo(0);
    expect(tiltFromPitchRoll(90, 0)).toBeCloseTo(90);
    expect(tiltFromPitchRoll(0, 45)).toBeCloseTo(45);
  });
  it('maps from the kit tilt channel through the threshold', () => {
    const hub = new KitHub();
    const c = resolveConfig('pourRate');
    hub.ingest([sample('imu.tilt', 10)], 100);
    expect(readKit('pourRate', hub, 150, c)).toBe(0);
    hub.ingest([sample('imu.tilt', 80)], 200);
    expect(readKit('pourRate', hub, 250, c)!).toBeGreaterThan(0.4);
  });
});

describe('normalization', () => {
  it('round-trips and clamps', () => {
    const c = resolveConfig('distance');
    expect(toNormalized(c, 250)).toBeCloseTo(0.5);
    expect(toNormalized(c, 9999)).toBe(1);
    expect(fromNormalized(c, 0.5)).toBeCloseTo(250);
    const p = KIND_CONFIG.pitch;
    expect(fromNormalized(p, toNormalized(p, 300))).toBeCloseTo(300, 3);
  });
});

describe('kit freshness', () => {
  it('reports nothing before any sample', () => {
    const hub = new KitHub();
    const c = resolveConfig('distance');
    expect(readKit('distance', hub, 0, c)).toBeUndefined();
    expect(pickSource({ kit: readKit('distance', hub, 0, c) })).toBe('touch');
  });

  it('is kit only while samples are within the window', () => {
    const hub = new KitHub();
    const c = resolveConfig('distance');
    hub.ingest([sample('tof.min_distance', 120)], 1000);
    expect(readKit('distance', hub, 1000 + FRESH_MS - 1, c)).toBe(120);
    expect(pickSource({ kit: 120 })).toBe('kit');
    expect(readKit('distance', hub, 1000 + FRESH_MS + 1, c)).toBeUndefined();
  });

  it('is per channel: a live tilt does not make distance kit', () => {
    const hub = new KitHub();
    hub.ingest([sample('imu.tilt', 20)], 1000);
    expect(readKit('distance', hub, 1100, resolveConfig('distance'))).toBeUndefined();
    expect(readKit('tilt', hub, 1100, resolveConfig('tilt'))).toBe(20);
  });

  it('treats out-of-range distance as far, not as a value', () => {
    const hub = new KitHub();
    hub.ingest([sample('tof.min_distance', 32767, { quality: ['out-of-range'] })], 0);
    expect(readKit('distance', hub, 10, resolveConfig('distance'))).toBe(500);
  });

  it('ignores simulated and recorded samples', () => {
    const hub = new KitHub();
    hub.ingest([sample('tof.min_distance', 100, { source: 'synthetic-fixture' }), sample('imu.tilt', 5, { source: 'physical-recorded' })], 0);
    expect(hub.anyFresh(10)).toBe(false);
    expect(hub.ignored).toBe(2);
  });

  it('maps temperature from either module, newest first', () => {
    const hub = new KitHub();
    const c = resolveConfig('temperature');
    hub.ingest([sample('climate.temperature', 22)], 100);
    hub.ingest([sample('co2.temperature', 25)], 200);
    expect(readKit('temperature', hub, 300, c)).toBe(25);
  });

  it('keeps button and knob on kit while the link lives, and knob is relative', () => {
    const hub = new KitHub();
    hub.ingest([sample('knob.position', 100), sample('button.pressed', 1)], 0);
    hub.ingest([sample('knob.position', 104)], 1000);
    const k = resolveConfig('knob');
    expect(readKit('knob', hub, 1500, k)).toBe(4);
    expect(readKit('button', hub, 1500, resolveConfig('button'))).toBe(1);
    hub.ingest([sample('button.pressed', 0)], 1600);
    expect(readKit('button', hub, 1700, resolveConfig('button'))).toBe(0);
    expect(readKit('button', hub, 5000, resolveConfig('button'))).toBeUndefined();
  });

  it('reads button 2 from its own channel, apart from button 1', () => {
    const hub = new KitHub();
    const c = resolveConfig('button2');
    hub.ingest([sample('button.pressed', 1)], 0);
    expect(readKit('button2', hub, 100, c)).toBeUndefined(); // button 1 says nothing about button 2
    hub.ingest([sample('button2.pressed', 1)], 200);
    expect(readKit('button2', hub, 300, c)).toBe(1);
    expect(readKit('button', hub, 300, resolveConfig('button'))).toBe(1);
    hub.ingest([sample('button2.pressed', 0)], 400);
    expect(readKit('button2', hub, 500, c)).toBe(0);
    expect(KIND_CONFIG.button2.phone).toBeNull();
  });

  it('shake decays after the event', () => {
    const hub = new KitHub();
    const c = resolveConfig('shake');
    hub.ingest([sample('imu.shake', 1), sample('imu.tilt', 0)], 0);
    const a = readKit('shake', hub, 10, c)!;
    hub.ingest([sample('imu.tilt', 0)], 800);
    const b = readKit('shake', hub, 810, c)!;
    expect(a).toBeGreaterThan(0.9);
    expect(b).toBeLessThan(0.3);
  });

  it('honours a user pick only when that source is delivering', () => {
    expect(pickSource({ kit: 1, phone: 2 }, 'phone')).toBe('phone');
    expect(pickSource({ kit: 1 }, 'phone')).toBe('kit');
    expect(availableSources({ phone: 1 })).toEqual(['phone', 'touch']);
  });
});

describe('kit status with a mocked station', () => {
  it('derives the honest state', () => {
    const base = { fresh: false, linkOpen: false, stationLink: 'offline' as const, ignoredSamples: 0 };
    expect(deriveKitState(base)).toBe('none');
    expect(deriveKitState({ ...base, stationLink: 'bridge' })).toBe('waiting');
    expect(deriveKitState({ ...base, linkOpen: true, ignoredSamples: 3 })).toBe('simulated');
    expect(deriveKitState({ ...base, fresh: true, linkOpen: true })).toBe('live');
  });
});

describe('pitch', () => {
  const tone = (hz: number, rate = 44100, n = 2048, amp = 0.3) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
  it('finds the pitch of a tone', () => {
    for (const hz of [110, 220, 440, 880]) expect(detectPitch(tone(hz), 44100)!).toBeCloseTo(hz, -1);
  });
  it('returns null for silence', () => {
    expect(detectPitch(new Float32Array(2048), 44100)).toBeNull();
  });
});
