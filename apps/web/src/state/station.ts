import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { SourceKind, StationProfile, StationState } from '@together/protocol';
import { readBridgeMessage, summarizeFeed, type Reading } from './stationProbe';
import { beginBridgeAttempt, bridgeCancelled, bridgeDropped, bridgeFailed, bridgeOpened, subscribeBridgeAccess } from './bridgeAccess';

/**
 * Station connection for the app frame (status chip, Home hint).
 *
 * Probes, in order: the local bridge WebSocket, then the local HTTP feed. Spaces that record data
 * use the @together/runtime adapters directly; this store only answers "is an instrument here?".
 * The bridge is only probed once it is allowed (bridgeAccess.ts), so a visit without a kit stays quiet.
 */
export const BRIDGE_URL: string = import.meta.env?.VITE_BRIDGE_URL ?? 'ws://127.0.0.1:8787';
export const FEED_URL: string | undefined = import.meta.env?.VITE_FEED_URL || undefined;

/** How the instrument was found. `feed` = local HTTP feed (readable, or reachable but cross-origin). */
export type StationLink = 'probing' | 'bridge' | 'feed' | 'offline';

export interface StationStore {
  link: StationLink;
  /** What the app should label data with right now: live when an instrument is found, else rehearsal. */
  source: SourceKind;
  profile: StationProfile | null;
  state?: StationState;
  /** Short status text from the bridge or feed. */
  detail?: string;
  /** False when the feed answered but its data cannot be read from this page (cross-origin). */
  readable: boolean;
  /** Most recent reading, if the link exposes data. Never invented. */
  latest?: Reading;
  /** True when the feed's sequence advanced since the previous poll. */
  streaming: boolean;
  checkedAt?: number;
  /** Host time (ms) the link opened. */
  connectedAt?: number;
  /** Host time (ms) the most recent real reading arrived (bridge sample, or a feed sequence that advanced). */
  lastSampleAt?: number;
  /** A real reading has arrived at some point in this session. */
  everReceived: boolean;
  /** What the current space is showing instead of live data (set by the Lab): rehearsal or a recording. */
  activity: SourceActivity;
  setActivity: (a: SourceActivity) => void;
  /** Start probing (reference-counted). Returns a stop function. */
  start: () => () => void;
  /** Probe now. */
  refresh: () => Promise<void>;
}

let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let socket: WebSocket | undefined;
let cancelPending: (() => void) | undefined;
let backoff = 4000;
let lastSeq: number | undefined;
let probing = false;
/** The feed answered without CORS once; skip the readable attempt until a manual refresh. */
let corsBlocked = false;
/** Feed polls since the last bridge attempt (the bridge is retried every few feed polls). */
let sinceBridge = 0;

const isConnected = (l: StationLink) => l === 'bridge' || l === 'feed';

function tryBridge(set: (p: Partial<StationStore>) => void): Promise<boolean> {
  return new Promise((resolve) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(BRIDGE_URL);
    } catch {
      bridgeFailed();
      resolve(false);
      return;
    }
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      cancelPending = undefined;
      clearTimeout(t);
      resolve(ok);
    };
    const t = setTimeout(() => {
      fail();
    }, 1500);
    function fail() {
      if (settled) return;
      done(false);
      bridgeFailed();
      ws.close();
    }
    cancelPending = () => {
      done(false);
      ws.close();
      bridgeCancelled();
    };
    ws.onopen = () => {
      if (settled) return;
      socket = ws;
      bridgeOpened();
      set({ link: 'bridge', source: 'physical-live', readable: true, checkedAt: Date.now(), connectedAt: Date.now() });
      try {
        ws.send(JSON.stringify({ type: 'describe' }));
      } catch {
        /* bridge will send hello on its own */
      }
      done(true);
    };
    ws.onmessage = (e) => {
      const u = typeof e.data === 'string' ? readBridgeMessage(e.data) : null;
      if (!u) return;
      set({
        ...(u.profile !== undefined && { profile: u.profile }),
        ...(u.state && { state: u.state }),
        ...(u.detail !== undefined && { detail: u.detail }),
        ...(u.latest && { latest: u.latest, streaming: true, lastSampleAt: Date.now(), everReceived: true }),
      });
    };
    ws.onerror = fail;
    ws.onclose = () => {
      if (socket === ws) {
        socket = undefined;
        bridgeDropped();
        set({ link: 'probing', streaming: false });
        schedule(500);
      }
      if (!settled) {
        done(false);
        bridgeFailed();
      }
    };
  });
}

async function tryFeed(set: (p: Partial<StationStore>) => void): Promise<boolean> {
  // An HTTP feed is an opt-in development source (VITE_FEED_URL); the product path is the bridge.
  if (!FEED_URL) return false;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 2000);
  try {
    if (corsBlocked) throw new Error('cors');
    // Readable when the feed sends CORS headers (or is proxied same-origin).
    const res = await fetch(FEED_URL, { cache: 'no-store', signal: ctl.signal });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const f = summarizeFeed(await res.json());
      const streaming = f.lastSeq !== undefined && lastSeq !== undefined && f.lastSeq > lastSeq;
      lastSeq = f.lastSeq;
      const now = Date.now();
      set({
        link: 'feed', source: 'physical-live', readable: true, detail: f.state, latest: f.latest, streaming, checkedAt: now,
        ...(streaming ? { lastSampleAt: now, everReceived: true } : {}),
      });
      return true;
    }
  } catch {
    // Cross-origin without CORS looks the same as "not running"; fall through to a reachability check.
  } finally {
    clearTimeout(t);
  }
  try {
    const ctl2 = new AbortController();
    const t2 = setTimeout(() => ctl2.abort(), 2000);
    await fetch(FEED_URL, { mode: 'no-cors', cache: 'no-store', signal: ctl2.signal });
    clearTimeout(t2);
    corsBlocked = true;
    set({ link: 'feed', source: 'physical-live', readable: false, latest: undefined, streaming: false, detail: undefined, checkedAt: Date.now() });
    return true;
  } catch {
    return false;
  }
}

let probe: () => Promise<void> = async () => {};

const OFFLINE: Partial<StationStore> = { link: 'offline', source: 'synthetic-fixture', readable: false, latest: undefined, streaming: false, detail: undefined, profile: null };

function schedule(ms: number) {
  clearTimeout(timer);
  if (users > 0) timer = setTimeout(() => void probe(), ms);
}

export const useStation = create<StationStore>()((set, get) => {
  probe = async () => {
    if (users === 0) return;
    if (typeof document !== 'undefined' && document.hidden) return schedule(5000);
    if (socket || probing) return; // bridge pushes updates; one probe at a time
    const onFeed = get().link === 'feed';
    const bridgeOk = (!onFeed || sinceBridge >= 5) && beginBridgeAttempt() === 'go';
    // Nothing to look for until a kit is asked for: no retry loop, subscribeBridgeAccess wakes us.
    if (!bridgeOk && !FEED_URL) return set({ ...OFFLINE, checkedAt: Date.now() });
    probing = true;
    try {
      if (bridgeOk) {
        sinceBridge = 0;
        if (await tryBridge(set)) return;
      }
      if (await tryFeed(set)) {
        sinceBridge += 1;
        backoff = 4000;
        return schedule(get().readable ? 1500 : 10000);
      }
    } finally {
      probing = false;
    }
    set({ ...OFFLINE, checkedAt: Date.now() });
    schedule(backoff);
    backoff = Math.min(backoff * 2, 30000);
  };

  return {
    link: 'probing',
    source: 'synthetic-fixture',
    profile: null,
    readable: false,
    streaming: false,
    everReceived: false,
    activity: 'none',
    setActivity: (activity) => set({ activity }),
    start: () => {
      users += 1;
      if (users === 1) {
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
        void probe();
      }
      return () => {
        users = Math.max(0, users - 1);
        if (users === 0) {
          clearTimeout(timer);
          cancelPending?.();
          if (socket) {
            const closing = socket;
            socket = undefined;
            closing.close();
            bridgeDropped();
          }
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
        }
      };
    },
    refresh: async () => {
      backoff = 4000;
      corsBlocked = false;
      sinceBridge = 5;
      clearTimeout(timer);
      await probe();
    },
  };
});

// The user asked for a kit, or the local server reported the bridge: look now.
subscribeBridgeAccess(() => {
  if (users === 0) return;
  backoff = 4000;
  sinceBridge = 5;
  schedule(0);
});

function onVisible() {
  if (!document.hidden && !isConnected(useStation.getState().link)) {
    backoff = 4000;
    schedule(0);
  }
}

// ---- Honest source status ----------------------------------------------------------------------

/** What a space shows instead of live data. */
export type SourceActivity = 'none' | 'rehearsal' | 'recorded';

/**
 * The one status every source label, chip and badge should show. Derived from when real readings
 * actually arrived, never from the link alone, so nothing can say "live" without data.
 *   no-instrument   nothing found, and nothing has been received this session
 *   connecting      looking for the instrument, or linked and waiting for the first reading
 *   live-receiving  real readings arriving now (the last one within the stale window)
 *   stale           linked, but no reading within the stale window
 *   disconnected    readings were received earlier in this session and the instrument is gone
 *   rehearsal       the space is showing synthetic data (always labelled Rehearsal)
 *   recorded        the space is replaying a recording
 */
export type SourceStatus = 'no-instrument' | 'connecting' | 'live-receiving' | 'stale' | 'disconnected' | 'rehearsal' | 'recorded';

export interface SourceStatusInput {
  link: StationLink;
  state?: StationState;
  readable: boolean;
  connectedAt?: number;
  lastSampleAt?: number;
  everReceived: boolean;
  activity?: SourceActivity;
}

/** Default: three seconds without a reading is stale (the bridge streams several readings a second). */
export const STALE_AFTER_MS = 3000;
/** The HTTP feed is polled every 1.5 s, so it gets a longer window. */
export const FEED_STALE_AFTER_MS = 5000;

/** Status of the instrument link alone (ignores rehearsal/recorded activity). */
export function deriveInstrumentStatus(s: SourceStatusInput, now: number, staleAfterMs?: number): Exclude<SourceStatus, 'rehearsal' | 'recorded'> {
  const windowMs = staleAfterMs ?? (s.link === 'feed' ? FEED_STALE_AFTER_MS : STALE_AFTER_MS);
  const lost = s.everReceived ? 'disconnected' : 'no-instrument';
  if (s.link === 'offline') return lost;
  if (s.link === 'probing') return s.everReceived ? 'disconnected' : 'connecting';
  // Linked to a bridge or feed. The board behind it may still be absent.
  if (s.state === 'disconnected' || s.state === 'permission-required') return lost;
  if (s.state === 'interrupted' || s.state === 'recovering') return 'disconnected';
  if (!s.readable) return 'stale'; // reachable, but its data cannot be read from this page
  if (s.lastSampleAt !== undefined && now - s.lastSampleAt <= windowMs) return 'live-receiving';
  if (s.lastSampleAt === undefined && (s.connectedAt === undefined || now - s.connectedAt <= windowMs)) return 'connecting';
  return 'stale';
}

/** The status to show for the data on screen: rehearsal or recorded activity first, else the instrument. */
export function deriveSourceStatus(s: SourceStatusInput, now: number, staleAfterMs?: number): SourceStatus {
  if (s.activity === 'rehearsal') return 'rehearsal';
  if (s.activity === 'recorded') return 'recorded';
  return deriveInstrumentStatus(s, now, staleAfterMs);
}

export interface SourceStatusView {
  /** Status for the data on screen. */
  status: SourceStatus;
  /** Status of the instrument link, independent of rehearsal/recorded. */
  instrument: Exclude<SourceStatus, 'rehearsal' | 'recorded'>;
  /** Milliseconds since the last real reading, if any arrived. */
  lastSampleAgeMs?: number;
  /** True only while real readings are arriving: the only state in which "Live" may be shown. */
  live: boolean;
}

/**
 * Hook: the honest source status, re-evaluated every second so it turns stale without new events.
 * Starts station probing for as long as it is mounted.
 */
export function useSourceStatus(opts: { probe?: boolean } = {}): SourceStatusView {
  const s = useStation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => (opts.probe === false ? undefined : useStation.getState().start()), [opts.probe]);
  const instrument = deriveInstrumentStatus(s, now);
  const status = deriveSourceStatus(s, now);
  return {
    status,
    instrument,
    ...(s.lastSampleAt !== undefined ? { lastSampleAgeMs: Math.max(0, now - s.lastSampleAt) } : {}),
    live: status === 'live-receiving',
  };
}
