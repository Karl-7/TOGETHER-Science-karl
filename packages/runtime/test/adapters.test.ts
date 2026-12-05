import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sample } from '@together/protocol';
import {
  BridgeAdapter, generateSynthetic, HttpFeedAdapter, LineSplitter, RecordedAdapter, StationMachine, SyntheticAdapter, WebSerialAdapter,
  type SerialLike, type StationStatus, type WebSocketLike,
} from '../src';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/recorded/2026-12-04-distance-min-static.ndjson', import.meta.url));
const pkt = (v: number) => ({ type: 'event', payload: { event_type: 'sensor', key: 'distance_min_distance', value: v, unit: 'mm', source: 'distance_sensor' } });

function collect(a: { onSamples(cb: (s: Sample[]) => void): unknown; onStatus(cb: (s: StationStatus) => void): unknown }) {
  const samples: Sample[] = [];
  const states: StationStatus[] = [];
  a.onSamples((s) => samples.push(...s));
  a.onStatus((s) => states.push(s));
  return { samples, states };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('StationMachine', () => {
  it('walks connect -> ready -> recording -> interrupted -> recovering -> recording', () => {
    const m = new StationMachine();
    expect(m.send('connect')).toBe('connected-unverified');
    expect(m.send('verified')).toBe('ready');
    expect(m.send('start')).toBe('recording');
    expect(m.send('link-lost')).toBe('interrupted');
    expect(m.send('start')).toBeUndefined();
    expect(m.send('retry')).toBe('recovering');
    expect(m.send('verified')).toBe('recording');
    expect(m.send('stop')).toBe('ready');
    expect(m.send('close')).toBe('disconnected');
  });
});

describe('HttpFeedAdapter', () => {
  function feed(responses: Array<unknown | Error>) {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      const r = responses.shift();
      if (r instanceof Error || r === undefined) throw r ?? new Error('offline');
      return { ok: true, status: 200, json: async () => r } as Response;
    });
    return { fetchImpl: fetchImpl as unknown as typeof fetch, urls };
  }

  it('skips the history buffer, dedupes by sequence and stamps host-monotonic time', async () => {
    let now = 1000;
    const { fetchImpl, urls } = feed([
      { state: 'COM4 open', events: [[1, pkt(10)], [2, pkt(11)]] },
      { state: 'COM4 open', events: [[2, pkt(11)], [3, pkt(12)], [4, { type: 'boot' }], [5, pkt(32767)]] },
      { state: 'COM4 open', events: [] },
    ]);
    const a = new HttpFeedAdapter('http://feed/events', { fetch: fetchImpl, now: () => now });
    const { samples, states } = collect(a);
    await a.connect();
    expect(samples).toEqual([]);
    expect(urls[0]).toBe('http://feed/events?after=0');
    now = 1500;
    await a.poll();
    expect(urls[1]).toBe('http://feed/events?after=2');
    expect(samples.map((s) => [s.seq, s.value])).toEqual([[3, 12], [5, 32767]]);
    expect(samples[0]).toMatchObject({ t: 0.5, clockDomain: 'host-monotonic', source: 'physical-live', channelId: 'tof.min_distance' });
    expect(samples[1]!.quality).toEqual(['out-of-range', 'invalid']);
    expect(states.at(-1)!.state).toBe('ready');
    expect(a.stats.ignored).toBe(1);
    await a.close();
  });

  it('marks a lost feed as interrupted while recording and flags the first sample after recovery', async () => {
    const { fetchImpl } = feed([
      { state: 'ok', events: [[1, pkt(1)]] },
      { state: 'ok', events: [[2, pkt(2)]] },
      new Error('refused'), new Error('refused'), new Error('refused'),
      { state: 'ok', events: [[3, pkt(3)], [4, pkt(4)]] }, // backlog after recovery: skipped
      { state: 'ok', events: [[5, pkt(5)]] },
    ]);
    const a = new HttpFeedAdapter('http://feed/events', { fetch: fetchImpl, now: () => Date.now() });
    const { samples, states } = collect(a);
    await a.connect();
    await a.poll();
    await a.start([]);
    expect(a.status.state).toBe('recording');
    await a.poll();
    await a.poll();
    await a.poll();
    expect(states.map((s) => s.state)).toContain('interrupted');
    expect(a.status.state).toBe('recovering');
    await a.poll();
    await a.poll();
    expect(samples.map((s) => s.value)).toEqual([2, 5]);
    expect(samples[1]!.quality).toContain('gap-before');
    expect(a.status.state).toBe('recording');
    await a.close();
  });

  it('reports the board as lost when the feed says the port is unavailable', async () => {
    const { fetchImpl } = feed([
      { state: 'ok', events: [] },
      { state: 'COM4 unavailable: could not open port', events: [] },
    ]);
    const a = new HttpFeedAdapter('http://feed/events', { fetch: fetchImpl, now: () => Date.now() });
    const { states } = collect(a);
    await a.connect();
    await a.poll();
    expect(states.at(-1)!.detail).toMatch(/unavailable/);
    expect(a.status.state).toBe('disconnected');
    await a.close();
  });
});

describe('stale detection', () => {
  it('raises stale after 3x the expected interval and clears on the next sample', async () => {
    const a = new SyntheticAdapter({ kind: 'linear', rateHz: 10 }, { now: () => Date.now() });
    const { states } = collect(a);
    await a.connect();
    vi.advanceTimersByTime(500);
    expect(a.status.stale).toBe(false);
    // Freeze emission by pausing the generator's clock source: stop its timer.
    (a as unknown as { timer: ReturnType<typeof setInterval> }).timer && clearInterval((a as unknown as { timer: ReturnType<typeof setInterval> }).timer);
    vi.advanceTimersByTime(250);
    expect(a.status.stale).toBe(false);
    vi.advanceTimersByTime(200);
    expect(a.status.stale).toBe(true);
    expect(states.at(-1)!.detail).toMatch(/No samples/);
    a.tick();
    expect(a.status.stale).toBe(false);
    await a.close();
  });
});

describe('RecordedAdapter', () => {
  it('replays the real capture with its original timing, labelled physical-recorded', async () => {
    const a = new RecordedAdapter(readFileSync(FIXTURE, 'utf8'), { now: () => Date.now() });
    const { samples, states } = collect(a);
    await a.connect();
    expect(a.backlogDropped).toBe(150);
    expect(a.allSamples()).toHaveLength(39);
    await a.start([]);
    vi.advanceTimersByTime(0);
    expect(samples).toHaveLength(1); // t = 0.568
    vi.advanceTimersByTime(517); // next frame at 1.086 s
    expect(samples).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(samples).toHaveLength(2);
    vi.advanceTimersByTime(30_000);
    expect(samples).toHaveLength(39);
    expect(samples.every((s) => s.source === 'physical-recorded')).toBe(true);
    expect(samples.map((s) => s.t)).toEqual([...samples.map((s) => s.t)].sort((x, y) => x - y));
    expect(states.at(-1)!.state).toBe('completed');
  });

  it('honours playback speed and can keep the backlog', async () => {
    const text = [0, 1, 2].map((t, i) => JSON.stringify({ host_t: t, seq: i + 1, packet: pkt(10 + i) })).join('\n');
    const a = new RecordedAdapter(text, { speed: 2, now: () => Date.now() });
    const { samples } = collect(a);
    await a.connect();
    await a.start([]);
    vi.advanceTimersByTime(499);
    expect(samples).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(samples).toHaveLength(2);
    const keep = new RecordedAdapter(`${JSON.stringify({ host_t: 0, packet: pkt(1) })}\n${JSON.stringify({ host_t: 0, packet: pkt(2) })}\n`, { dropBacklog: false });
    expect(keep.allSamples()).toHaveLength(2);
  });
});

describe('SyntheticAdapter', () => {
  it('always labels samples synthetic-fixture, for every spec', async () => {
    for (const spec of [{ kind: 'oscillation' as const }, { kind: 'linear' as const }, { kind: 'depth-scene' as const }]) {
      const s = generateSynthetic(spec, 0, 30);
      expect(s.length).toBeGreaterThan(0);
      expect(s.every((x) => x.source === 'synthetic-fixture' && x.clockDomain === 'fixture')).toBe(true);
    }
    const a = new SyntheticAdapter({ kind: 'depth-scene', rateHz: 10 }, { now: () => Date.now() });
    expect(a.source).toBe('synthetic-fixture');
    expect(a.describe().transport).toBe('synthetic');
    const { samples } = collect(a);
    await a.connect();
    vi.advanceTimersByTime(1000);
    expect(samples.filter((s) => s.channelId === 'tof.zones').length).toBeGreaterThanOrEqual(10);
    expect(samples.every((s) => s.source === 'synthetic-fixture')).toBe(true);
    await a.close();
  });

  it('is deterministic and stays in sensor range', () => {
    const spec = { kind: 'oscillation' as const, centerMm: 300, amplitudeMm: 100, noiseMm: 3, seed: 7 };
    const a = generateSynthetic(spec, 0, 100);
    expect(generateSynthetic(spec, 0, 100)).toEqual(a);
    expect(a.every((s) => typeof s.value === 'number' && s.value >= 180 && s.value <= 420)).toBe(true);
  });
});

describe('BridgeAdapter', () => {
  class FakeWS implements WebSocketLike {
    static last: FakeWS;
    readyState = 0;
    sent: unknown[] = [];
    onopen: ((ev: unknown) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    constructor(readonly url: string) {
      FakeWS.last = this;
    }
    send(d: string) {
      this.sent.push(JSON.parse(d));
    }
    close() {
      this.readyState = 3;
      this.onclose?.({});
    }
    recv(m: unknown) {
      this.readyState = 1;
      this.onmessage?.({ data: JSON.stringify(m) });
    }
  }

  it('speaks hello / start / samples and refuses relabelled samples', async () => {
    const a = new BridgeAdapter('ws://x', { WebSocketImpl: FakeWS, now: () => Date.now() });
    const { samples } = collect(a);
    const p = a.connect();
    const station = new SyntheticAdapter({ kind: 'linear' }).describe();
    FakeWS.last.recv({ type: 'hello', bridgeVersion: '0.1', protocol: '0.1.0', station });
    await p;
    expect(a.status.state).toBe('ready');
    await a.start(['tof.min_distance'], 'run-1');
    expect(FakeWS.last.sent[0]).toEqual({ type: 'start', runId: 'run-1', channels: ['tof.min_distance'] });
    const s = { stationId: 's', channelId: 'tof.min_distance', t: 1, clockDomain: 'host-monotonic', value: 5, unit: 'mm', source: 'physical-live', quality: ['ok'] };
    FakeWS.last.recv({ type: 'samples', samples: [s, { ...s, source: 'synthetic-fixture' }] });
    expect(samples).toHaveLength(1);
    expect(samples[0]!.runId).toBe('run-1');
    FakeWS.last.close();
    expect(a.status.state).toBe('recovering');
    await a.close();
  });
});

describe('WebSerialAdapter', () => {
  it('reports unsupported browsers instead of crashing', async () => {
    expect(WebSerialAdapter.isSupported(undefined)).toBe(false);
    const a = new WebSerialAdapter({ serial: undefined });
    await expect(a.connect()).rejects.toThrow(/not supported/);
  });

  it('asks for permission when no port is granted, then reads split lines', async () => {
    const chunks = ['{"type":"event","payload":{"event_type":"sensor","key":"distance_min_', 'distance","value":42,"unit":"mm"}}\n{"type":"boot"}\n', 'garbage\n'];
    const enc = new TextEncoder();
    const port = {
      open: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      getInfo: () => ({ usbVendorId: 0x303a }),
      setSignals: vi.fn(async () => {}),
      readable: new ReadableStream<Uint8Array>({ start(c) { chunks.forEach((x) => c.enqueue(enc.encode(x))); c.close(); } }),
    };
    const serial: SerialLike = { getPorts: async () => [], requestPort: async () => port };
    const a = new WebSerialAdapter({ serial, now: () => Date.now() });
    const { samples, states } = collect(a);
    await a.connect();
    expect(a.status.state).toBe('permission-required');
    await a.requestPermission();
    expect(port.open).toHaveBeenCalledWith({ baudRate: 115200 });
    expect(port.setSignals).toHaveBeenCalledWith({ dataTerminalReady: true, requestToSend: false });
    await vi.waitFor(() => expect(samples).toHaveLength(1));
    expect(samples[0]).toMatchObject({ value: 42, channelId: 'tof.min_distance', source: 'physical-live' });
    expect(a.stats.malformed).toBe(1);
    expect(states.map((s) => s.state)).toContain('ready');
    await a.close();
  });
});

describe('WebSerialAdapter with the labbase firmware', () => {
  const enc = new TextEncoder();
  const sLine = (ms: number, extra: Partial<Record<number, number>> = {}) => {
    const v = [120, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, ms];
    for (const [i, x] of Object.entries(extra)) v[Number(i)] = x!;
    return `${JSON.stringify({ type: 'event', payload: { event_type: 'sensor', key: 's', value: v } })}\n`;
  };

  async function open() {
    const written: string[] = [];
    const port = {
      open: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      getInfo: () => ({ usbVendorId: 0x303a }),
      readable: new ReadableStream<Uint8Array>({ start() { /* stays open */ } }),
      writable: new WritableStream<Uint8Array>({ write(chunk) { written.push(new TextDecoder().decode(chunk)); } }),
    };
    const serial: SerialLike = { getPorts: async () => [], requestPort: async () => port };
    const a = new WebSerialAdapter({ serial, now: () => Date.now() });
    const { samples } = collect(a);
    await a.requestPermission();
    return { a, samples, written };
  }

  it('turns s and z lines into the channels the experiences read, on the board clock', async () => {
    const { a, samples } = await open();
    a.ingestText(new LineSplitter(), sLine(1000, { 11: 0 }) + `${JSON.stringify({ type: 'event', payload: { event_type: 'sensor', key: 'z', value: new Array(64).fill(250) } })}\n`);
    const ids = new Set(samples.map((s) => s.channelId));
    for (const id of ['labbase.raw', 'tof.min_distance', 'imu.accel', 'imu.tilt', 'knob.position', 'button.pressed', 'tof.zones']) expect(ids.has(id), id).toBe(true);
    expect(samples.find((s) => s.channelId === 'labbase.raw')).toMatchObject({ t: 1, clockDomain: 'device-monotonic', source: 'physical-live' });
    expect(samples.find((s) => s.channelId === 'tof.zones')!.value).toMatchObject({ rows: 8, cols: 8 });
    await a.close();
  });

  it('writes fx frames one at a time, waits for the ack, and refuses invalid frames', async () => {
    const { a, written } = await open();
    const splitter = new LineSplitter();
    expect(a.sendFx('m999')).toBe(false);
    expect(a.sendFx('m10')).toBe(true);
    expect(a.sendFx('m20;z1')).toBe(true);
    await vi.waitFor(() => expect(written).toHaveLength(1));
    expect(JSON.parse(written[0]!)).toEqual({ action: 'fx', value: 'm10' });
    a.ingestText(splitter, '{"type":"ack","payload":{"action":"fx","ok":true}}\n');
    await vi.waitFor(() => expect(written).toHaveLength(2));
    expect(JSON.parse(written[1]!)).toEqual({ action: 'fx', value: 'm20;z1' });
    await a.close();
  });

  it('cannot send before a port is open', () => {
    expect(new WebSerialAdapter({ serial: undefined }).sendFx('m10')).toBe(false);
  });
});
