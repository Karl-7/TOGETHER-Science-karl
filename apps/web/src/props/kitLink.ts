import { BridgeMessage, type Sample } from '@together/protocol';
import { fxError } from '@together/runtime';
import { BRIDGE_URL } from '../state/station';
import { beginBridgeAttempt, bridgeCancelled, bridgeDropped, bridgeFailed, bridgeOpened, requestBridge, subscribeBridgeAccess } from '../state/bridgeAccess';
import { createAdapter, webSerialAvailable, type LabAdapter } from '../lab/adapters';
import { kitHub } from './kitHub';

/**
 * Keeps the kit hub fed: the local bridge (WebSocket, retried with backoff) and, on request, Web Serial
 * through the runtime adapter. Reference-counted: it only runs while a prop is mounted, and the bridge
 * is only contacted once it is allowed (state/bridgeAccess.ts).
 */
let users = 0;
let ws: WebSocket | undefined;
let openingTimeout: ReturnType<typeof setTimeout> | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let backoff = 2000;
let serial: LabAdapter | undefined;
let serialOff: (() => void) | undefined;
let bridgeOpen = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const kitLinkState = () => ({ bridgeOpen, serialOpen: !!serial });
export const subscribeKitLink = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

function openBridge() {
  if (users === 0 || ws || typeof WebSocket === 'undefined' || beginBridgeAttempt() !== 'go') return;
  let sock: WebSocket;
  try { sock = new WebSocket(BRIDGE_URL); } catch { bridgeFailed(); return; }
  ws = sock;
  openingTimeout = setTimeout(() => {
    if (ws !== sock || bridgeOpen) return;
    ws = undefined;
    bridgeFailed();
    sock.close();
  }, 1500);
  sock.onopen = () => {
    if (ws !== sock) return;
    clearTimeout(openingTimeout);
    bridgeOpen = true;
    backoff = 2000;
    kitHub.reset();
    bridgeOpened();
    notify();
  };
  sock.onmessage = (e) => {
    if (ws !== sock || typeof e.data !== 'string') return;
    let json: unknown;
    try { json = JSON.parse(e.data); } catch { return; }
    const m = BridgeMessage.safeParse(json);
    if (m.success && m.data.type === 'samples') kitHub.ingest(m.data.samples, performance.now());
  };
  sock.onerror = () => { /* onclose follows */ };
  sock.onclose = () => {
    if (ws !== sock) return;
    clearTimeout(openingTimeout);
    ws = undefined;
    const wasOpen = bridgeOpen;
    bridgeOpen = false;
    if (wasOpen) bridgeDropped();
    else bridgeFailed();
    notify();
    schedule();
  };
}

function schedule() {
  clearTimeout(retry);
  if (users === 0) return;
  retry = setTimeout(openBridge, backoff);
  backoff = Math.min(backoff * 2, 15000);
}

export function acquireKit(): () => void {
  users += 1;
  if (users === 1) openBridge();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    users = Math.max(0, users - 1);
    if (users === 0) {
      clearTimeout(retry);
      clearTimeout(openingTimeout);
      const s = ws;
      ws = undefined;
      s?.close();
      if (s && bridgeOpen) bridgeDropped();
      else if (s) bridgeCancelled();
      bridgeOpen = false;
    }
  };
}

subscribeBridgeAccess(() => {
  backoff = 2000;
  clearTimeout(retry);
  openBridge();
});

/** The user asked for the kit: allow the bridge for this visit and try it now (resets the backoff). */
export function connectBridge() {
  requestBridge();
  backoff = 2000;
  clearTimeout(retry);
  openBridge();
}

let connecting: Promise<void> | undefined;

/**
 * Open the Web Serial picker (needs a tap) and stream into the hub. Throws a readable message on failure. A call
 * while one is under way joins it (two adapters on one port read nothing).
 */
export function connectSerial(): Promise<void> {
  return (connecting ??= openSerial().finally(() => (connecting = undefined)));
}

async function openSerial(): Promise<void> {
  if (!webSerialAvailable()) throw new Error('USB needs Chrome or Edge on a computer.');
  // Let go of the port we hold first: a second adapter on a port still open would find its stream locked and read
  // nothing, and closing the old one afterwards would close the port under it.
  await releaseSerial();
  const { adapter } = await createAdapter('serial');
  await adapter.connect();
  // No port allowed for this site yet: show the browser's port picker (still inside the click that asked for USB).
  const status = (adapter as unknown as { status?: unknown }).status;
  const waiting = typeof status === 'object' && status !== null && (status as { state?: unknown }).state === 'permission-required';
  if (waiting && adapter.requestPermission) await adapter.requestPermission();
  serial = adapter;
  kitHub.reset();
  const off = adapter.onSamples((s: Sample[]) => kitHub.ingest(s, performance.now()));
  serialOff = typeof off === 'function' ? off : undefined;
  notify();
}

/** Let go of the USB port (the firmware installer needs it to itself); the next connectSerial opens it again. */
export async function releaseSerial(): Promise<void> {
  const held = serial;
  serialOff?.();
  serialOff = undefined;
  serial = undefined;
  if (held) {
    await held.close();
    kitHub.reset();
    notify();
  }
}

export { webSerialAvailable };

/**
 * Colour output: the bridge's `led` command fills the neopixel module with one colour. It is rate-limited
 * there (about 20 a second), and here we send at most one every 50 ms, always ending on the latest colour.
 */
export const LED_COMMAND_SUPPORTED = true;
export const LED_MIN_INTERVAL_MS = 50;

let ledLast = -Infinity;
let ledPending: [number, number, number] | undefined;
let ledTimer: ReturnType<typeof setTimeout> | undefined;
const clamp255 = (x: number) => Math.max(0, Math.min(255, Math.round(Number.isFinite(x) ? x : 0)));

function ledWrite(c: [number, number, number]): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ledLast = Date.now();
  ws.send(JSON.stringify({ type: 'led', r: c[0], g: c[1], b: c[2] }));
  return true;
}

/**
 * One labbase output frame (see the `fx` BridgeCommand). Callers send only what changed. Over the bridge it keeps one
 * action in flight and the newest waiting; with no bridge open the serial adapter does the same itself. The frame is
 * checked against the firmware grammar first. Returns false when it is invalid or there is nowhere to send it.
 */
export function sendFx(value: string): boolean {
  if (fxError(value) !== undefined) return false;
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'fx', value }));
    return true;
  }
  return serial?.sendFx?.(value) ?? false;
}

/** Returns whether the colour was sent now or queued for the next slot (false: no open bridge). */
export function sendLed(r: number, g: number, b: number): boolean {
  if (!LED_COMMAND_SUPPORTED || !ws || ws.readyState !== WebSocket.OPEN) return false;
  const c: [number, number, number] = [clamp255(r), clamp255(g), clamp255(b)];
  const wait = ledLast + LED_MIN_INTERVAL_MS - Date.now();
  if (wait <= 0 && ledTimer === undefined) return ledWrite(c);
  ledPending = c;
  if (ledTimer === undefined) {
    ledTimer = setTimeout(() => {
      ledTimer = undefined;
      const p = ledPending;
      ledPending = undefined;
      if (p) ledWrite(p);
    }, Math.max(0, wait));
  }
  return true;
}
