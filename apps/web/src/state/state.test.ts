import { describe, expect, it } from 'vitest';
import { summarizeFeed, readBridgeMessage, OUT_OF_RANGE } from './stationProbe';

const ev = (value: number) => ({ type: 'event', payload: { event_type: 'sensor', key: 'distance_min_distance', value, unit: 'mm' } });

describe('summarizeFeed', () => {
  it('takes the latest event and highest sequence', () => {
    const f = summarizeFeed({ state: 'COM4 open', events: [[10, ev(18)], [11, { type: 'boot' }], [12, ev(240)]] });
    expect(f.state).toBe('COM4 open');
    expect(f.lastSeq).toBe(12);
    expect(f.latest).toMatchObject({ value: 240, unit: 'mm', quality: 'ok', source: 'physical-live', seq: 12 });
  });

  it('reports out-of-range as null, never as 32767', () => {
    const f = summarizeFeed({ events: [[1, ev(OUT_OF_RANGE)]] });
    expect(f.latest?.value).toBeNull();
    expect(f.latest?.quality).toBe('out-of-range');
  });

  it('survives unknown shapes', () => {
    expect(summarizeFeed('nope')).toEqual({ eventCount: 0 });
    expect(summarizeFeed({ events: [[1, null]] }).latest).toBeUndefined();
  });
});

describe('readBridgeMessage', () => {
  it('reads status and rejects invalid messages', () => {
    expect(readBridgeMessage('{"type":"status","state":"ready"}')).toEqual({ state: 'ready', detail: undefined });
    expect(readBridgeMessage('{"type":"status","state":"made-up"}')).toBeNull();
    expect(readBridgeMessage('not json')).toBeNull();
  });

  it('keeps the sample source label from the bridge', () => {
    const msg = {
      type: 'samples',
      samples: [{ stationId: 's', channelId: 'tof.min_distance', t: 1, clockDomain: 'device-monotonic', value: 51, unit: 'mm', source: 'physical-recorded' }],
    };
    expect(readBridgeMessage(JSON.stringify(msg))?.latest).toMatchObject({ value: 51, source: 'physical-recorded' });
  });
});
