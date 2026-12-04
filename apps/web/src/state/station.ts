import { create } from 'zustand';
import type { SourceKind, StationProfile, StationState } from '@together/protocol';
import { readBridgeMessage, summarizeFeed, type Reading } from './stationProbe';

/**
 * Station connection for the app frame (status chip, Home hint).
 *
 * Probes, in order: the local bridge WebSocket, then the local HTTP feed. Spaces that record data
 * use the @together/runtime adapters directly; this store only answers "is an instrument here?".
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
  /** Start probing (reference-counted). Returns a stop function. */
  start: () => () => void;
  /** Probe now. */
  refresh: () => Promise<void>;
}

let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let socket: WebSocket | undefined;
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
      resolve(false);
      return;
    }
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      resolve(ok);
    };
    const t = setTimeout(() => {
      ws.close();
      done(false);
    }, 1500);
    ws.onopen = () => {
      socket = ws;
      set({ link: 'bridge', source: 'physical-live', readable: true, checkedAt: Date.now() });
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
        ...(u.latest && { latest: u.latest, streaming: true }),
      });
    };
    ws.onerror = () => done(false);
    ws.onclose = () => {
      if (socket === ws) {
        socket = undefined;
        set({ link: 'probing', streaming: false });
        schedule(500);
      }
      done(false);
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
      set({ link: 'feed', source: 'physical-live', readable: true, detail: f.state, latest: f.latest, streaming, checkedAt: Date.now() });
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

function schedule(ms: number) {
  clearTimeout(timer);
  if (users > 0) timer = setTimeout(() => void probe(), ms);
}

export const useStation = create<StationStore>()((set, get) => {
  probe = async () => {
    if (users === 0) return;
    if (typeof document !== 'undefined' && document.hidden) return schedule(5000);
    if (socket || probing) return; // bridge pushes updates; one probe at a time
    probing = true;
    try {
      const onFeed = get().link === 'feed';
      if (!onFeed || sinceBridge >= 5) {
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
    set({ link: 'offline', source: 'synthetic-fixture', readable: false, latest: undefined, streaming: false, detail: undefined, profile: null, checkedAt: Date.now() });
    schedule(backoff);
    backoff = Math.min(backoff * 2, 30000);
  };

  return {
    link: 'probing',
    source: 'synthetic-fixture',
    profile: null,
    readable: false,
    streaming: false,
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
          socket?.close();
          socket = undefined;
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

function onVisible() {
  if (!document.hidden && !isConnected(useStation.getState().link)) {
    backoff = 4000;
    schedule(0);
  }
}
