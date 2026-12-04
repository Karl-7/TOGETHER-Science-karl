// Pure helpers for reading the local station (bridge messages and the HTTP feed). No I/O here.
import { BridgeMessage, type SourceKind, type StationProfile, type StationState } from '@together/protocol';

/** Firmware sentinel for "no target in range". */
export const OUT_OF_RANGE = 32767;

export interface Reading {
  /** Firmware key or channel id, e.g. "distance_min_distance" / "tof.min_distance". */
  channel: string;
  /** null when the instrument reported no valid value (e.g. out of range). Never filled in. */
  value: number | null;
  unit: string;
  quality: 'ok' | 'out-of-range' | 'invalid';
  source: SourceKind;
  /** Feed sequence number when known. */
  seq?: number;
}

export interface FeedSummary {
  /** Feed's own status line, e.g. "COM4 open". */
  state?: string;
  latest?: Reading;
  /** Highest sequence number seen; used to tell a streaming feed from a stalled one. */
  lastSeq?: number;
  eventCount: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Summarise the local HTTP feed payload: `{state, events: [[seq, packet], ...]}` where packet is an
 * Atech line such as `{"type":"event","payload":{"key":"distance_min_distance","value":18,"unit":"mm"}}`.
 * Unknown shapes return an empty summary rather than throwing.
 */
export function summarizeFeed(json: unknown): FeedSummary {
  if (!isRecord(json)) return { eventCount: 0 };
  const state = typeof json.state === 'string' ? json.state : undefined;
  const events = Array.isArray(json.events) ? json.events : [];
  let latest: Reading | undefined;
  let lastSeq: number | undefined;
  for (const item of events) {
    const [seq, packet] = Array.isArray(item) ? item : [undefined, item];
    if (typeof seq === 'number') lastSeq = Math.max(lastSeq ?? seq, seq);
    if (!isRecord(packet) || packet.type !== 'event' || !isRecord(packet.payload)) continue;
    const { key, value, unit } = packet.payload;
    if (typeof key !== 'string' || typeof value !== 'number') continue;
    const outOfRange = value === OUT_OF_RANGE;
    latest = {
      channel: key,
      value: outOfRange ? null : value,
      unit: typeof unit === 'string' ? unit : '',
      quality: outOfRange ? 'out-of-range' : 'ok',
      source: 'physical-live',
      seq: typeof seq === 'number' ? seq : undefined,
    };
  }
  return { state, latest, lastSeq, eventCount: events.length };
}

export interface BridgeUpdate {
  profile?: StationProfile | null;
  state?: StationState;
  detail?: string;
  latest?: Reading;
}

/** Apply one raw bridge WebSocket message. Invalid messages are ignored (returns null). */
export function readBridgeMessage(raw: string): BridgeUpdate | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = BridgeMessage.safeParse(data);
  if (!parsed.success) return null;
  const m = parsed.data;
  switch (m.type) {
    case 'hello':
      return { profile: m.station };
    case 'status':
      return { state: m.state, detail: m.detail };
    case 'samples': {
      const s = [...m.samples].reverse().find((x) => typeof x.value === 'number');
      if (!s) return {};
      const quality = s.quality.includes('out-of-range') ? 'out-of-range' : s.quality.includes('invalid') ? 'invalid' : 'ok';
      return {
        latest: {
          channel: s.channelId,
          value: quality === 'ok' ? (s.value as number) : null,
          unit: s.unit,
          quality,
          source: s.source,
          seq: s.seq,
        },
      };
    }
    default:
      return {};
  }
}
