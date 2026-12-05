import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FxGate, fxError, fxMerge, LABBASE_UNITS, LabbaseDecoder, labbaseSamples, type LabbaseOut } from './labbase';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const fixture = <T>(name: string): T => JSON.parse(readFileSync(path.join(root, 'fixtures', 'labbase', name), 'utf8')) as T;

describe('labbase decoder (same fixtures as bridge/test_bridge.py)', () => {
  interface Case { name: string; lines: { key: string; value: number[] }[]; expect: { channel: string; value: unknown; quality: string[]; t: number }[][] }
  for (const c of fixture<Case[]>('decode.json')) {
    it(c.name, () => {
      const dec = new LabbaseDecoder();
      c.lines.forEach((line, i) => {
        const got: LabbaseOut[] = line.key === 's' ? dec.decodeSensor(line.value) : [dec.decodeZones(line.value)].filter((x): x is LabbaseOut => !!x);
        const want = c.expect[i]!;
        expect(got.map((o) => o.channel), `line ${i}`).toEqual(want.map((e) => e.channel));
        got.forEach((o, k) => {
          const e = want[k]!;
          expect(o.quality).toEqual(e.quality);
          expect(o.t).toBeCloseTo(e.t, 6);
          if (Array.isArray(e.value)) (o.value as number[]).forEach((x, j) => expect(x).toBeCloseTo((e.value as number[])[j]!, 6));
          else if (typeof e.value === 'number') expect(o.value as number).toBeCloseTo(e.value, 6);
          else expect(o.value).toEqual(e.value);
        });
      });
    });
  }

  it('emits the units the registry gives each channel', () => {
    const dir = path.join(root, 'registry', 'modules');
    const units = new Map<string, string>();
    for (const f of readdirSync(dir)) for (const ch of (JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as { channels: { id: string; quantity: { unit: string } }[] }).channels) units.set(ch.id, ch.quantity.unit);
    for (const [id, unit] of Object.entries(LABBASE_UNITS)) expect(units.get(id), id).toBe(unit);
  });

  it('turns payloads into samples on the board clock, and leaves other keys alone', () => {
    const dec = new LabbaseDecoder();
    const ctx = { stationId: 'st', source: 'physical-live' as const, hostT: 9, seq: () => 0 };
    const s = labbaseSamples(dec, { key: 's', value: [90, 0, 0, 1, 0, 0, 0, 4, 0, 0, 0, 0, 0, 2000] }, ctx)!;
    expect(s.every((x) => x.clockDomain === 'device-monotonic' && x.t === 2)).toBe(true);
    const z = labbaseSamples(dec, { key: 'z', value: new Array(64).fill(0) }, ctx)!;
    expect(z[0]).toMatchObject({ channelId: 'tof.zones', t: 2, quality: ['out-of-range'] });
    expect(labbaseSamples(dec, { key: 'distance_min_distance', value: 5 }, ctx)).toBeUndefined();
    expect(labbaseSamples(dec, { key: 's', value: [1, 2, 3] }, ctx)).toBeUndefined();
    const raw = [90, 0.012, 0, 0.999, 0, 0, 0, 4, 0, 0, 0, 0, 0, 2033, 5120];
    expect(labbaseSamples(dec, { key: 's', value: raw }, ctx)!.find((x) => x.channelId === 'labbase.raw')!.value).toEqual(raw);
  });
});

describe('fx grammar (same fixtures as bridge/test_bridge.py)', () => {
  for (const c of fixture<{ name: string; value: string; ok: boolean }[]>('fx.json')) {
    it(`${c.ok ? 'accepts' : 'rejects'} ${c.name}`, () => {
      expect(fxError(c.value) === undefined, fxError(c.value)).toBe(c.ok);
    });
  }
  it('rejects non-strings', () => {
    expect(fxError(5)).toBeDefined();
    expect(fxError(undefined)).toBeDefined();
  });
  for (const c of fixture<{ name: string; pending: string | null; next: string; out: string }[]>('merge.json')) {
    it(`merges waiting frames: ${c.name}`, () => {
      expect(fxMerge(c.pending ?? undefined, c.next)).toBe(c.out);
    });
  }
});

describe('FxGate', () => {
  let now = 0;
  let wrote: string[];
  let gate: FxGate;
  beforeEach(() => {
    vi.useFakeTimers();
    now = 0;
    wrote = [];
    gate = new FxGate({ write: (v) => wrote.push(v), now: () => now, timeoutMs: 300 });
  });
  afterEach(() => vi.useRealTimers());

  it('keeps one in flight and sends the merged newest after the ack', () => {
    gate.offer('m10');
    gate.offer('m20;t440,50');
    gate.offer('m30');
    expect(wrote).toEqual(['m10']);
    gate.ack();
    expect(wrote).toEqual(['m10', 't440,50;m30']);
    gate.ack();
    expect(wrote).toHaveLength(2);
    gate.offer('z1');
    expect(wrote).toEqual(['m10', 't440,50;m30', 'z1']);
  });

  it('goes on without an ack after the timeout, as the lab page does', () => {
    gate.offer('m10');
    gate.offer('m20');
    now = 300;
    vi.advanceTimersByTime(300);
    expect(wrote).toEqual(['m10', 'm20']);
  });

  it('reset forgets the frame in flight and the waiting one', () => {
    gate.offer('m10');
    gate.offer('m20');
    gate.reset();
    vi.advanceTimersByTime(1000);
    expect(wrote).toEqual(['m10']);
    gate.offer('m30');
    expect(wrote).toEqual(['m10', 'm30']);
  });
});
