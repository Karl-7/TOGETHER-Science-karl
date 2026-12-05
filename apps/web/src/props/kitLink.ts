import { BridgeMessage, type Sample } from '@together/protocol';
import { BRIDGE_URL } from '../state/station';
import { createAdapter, webSerialAvailable, type LabAdapter } from '../lab/adapters';
import { kitHub } from './kitHub';

/**
 * Keeps the kit hub fed: the local bridge (WebSocket, retried with backoff) and, on request, Web Serial
 * through the runtime adapter. Reference-counted: it only runs while a prop is mounted.
 */
let users = 0;
let ws: WebSocket | undefined;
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
  if (users === 0 || ws || typeof WebSocket === 'undefined') return;
  let sock: WebSocket;
  try { sock = new WebSocket(BRIDGE_URL); } catch { return schedule(); }
  ws = sock;
  sock.onopen = () => { bridgeOpen = true; backoff = 2000; kitHub.reset(); notify(); };
  sock.onmessage = (e) => {
    if (typeof e.data !== 'string') return;
    let json: unknown;
    try { json = JSON.parse(e.data); } catch { return; }
    const m = BridgeMessage.safeParse(json);
    if (m.success && m.data.type === 'samples') kitHub.ingest(m.data.samples, performance.now());
  };
  sock.onerror = () => { /* onclose follows */ };
  sock.onclose = () => {
    if (ws === sock) ws = undefined;
    bridgeOpen = false;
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
      const s = ws;
      ws = undefined;
      s?.close();
      bridgeOpen = false;
    }
  };
}

/** Try the bridge now (resets the backoff). */
export function connectBridge() {
  backoff = 2000;
  clearTimeout(retry);
  openBridge();
}

/** Open the Web Serial picker (needs a tap) and stream into the hub. Throws a readable message on failure. */
export async function connectSerial(): Promise<void> {
  if (!webSerialAvailable()) throw new Error('USB needs Chrome or Edge on a computer.');
  const { adapter } = await createAdapter('serial');
  await adapter.connect();
  serialOff?.();
  void serial?.close();
  serial = adapter;
  kitHub.reset();
  const off = adapter.onSamples((s: Sample[]) => kitHub.ingest(s, performance.now()));
  serialOff = typeof off === 'function' ? off : undefined;
  notify();
}

export { webSerialAvailable };

/**
 * Colour output. The bridge only knows the named indicate states today, so there is no way to send a free
 * RGB colour. Flip this when the bridge gains an `led` command (see PROPS.md).
 */
export const LED_COMMAND_SUPPORTED = false;

export function sendLed(r: number, g: number, b: number): boolean {
  if (!LED_COMMAND_SUPPORTED || !ws || ws.readyState !== WebSocket.OPEN) return false;
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
  ws.send(JSON.stringify({ type: 'led', r: c(r), g: c(g), b: c(b) }));
  return true;
}
