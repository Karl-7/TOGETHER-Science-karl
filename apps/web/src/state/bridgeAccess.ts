/**
 * When the app may contact the local sensor bridge (ws://127.0.0.1:8787).
 *
 * A page that knocks on a loopback port it cannot reach logs a refused connection, and a public site doing
 * so can make the browser ask the visitor for local network access. So a visit without a kit stays quiet:
 *   - on any site, the bridge is tried once each time the user asks for a kit (Connect kit);
 *   - on a page served from this computer (the dev server or `vite preview`), the server is asked first
 *     whether the bridge is listening, and the app connects on its own only when it is.
 * One attempt is shared by everything that wants the bridge: whoever starts it holds it, the rest wait
 * for it to open. An attempt that fails switches the bridge off until the next request, so nothing retries
 * into a refused port. A link that opened and then dropped gets one fresh attempt.
 */

/** Same-origin endpoint added by the dev and preview servers (apps/web/vite.config.ts). */
export const LOCAL_BRIDGE_CHECK_URL = '/__bridge-status';
const RECHECK_AFTER_MS = 5000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** off: do not contact. ready: one attempt may start. trying: an attempt is in flight. open: the bridge answered. */
type Access = 'off' | 'ready' | 'trying' | 'open';
let access: Access = 'off';
let openSockets = 0;
let localCheckedAt = -Infinity;
let localChecking = false;
/** A local page whose bridge attempt failed stops checking on its own until the next request or reload. */
let localGaveUp = false;
const listeners = new Set<() => void>();

function set(next: Access): void {
  if (access === next) return;
  access = next;
  listeners.forEach((l) => l());
}

/** True when the page itself is served from this computer. */
export function servedLocally(hostname: string = typeof location === 'undefined' ? '' : location.hostname): boolean {
  const h = hostname.toLowerCase();
  return LOCAL_HOSTS.has(h) || h.endsWith('.localhost');
}

/** Asks the local server, same origin and so without console noise, whether the bridge is listening. */
function checkLocal(): void {
  if (localGaveUp || localChecking || !servedLocally() || typeof fetch === 'undefined') return;
  if (Date.now() - localCheckedAt < RECHECK_AFTER_MS) return;
  localChecking = true;
  localCheckedAt = Date.now();
  fetch(LOCAL_BRIDGE_CHECK_URL, { cache: 'no-store' })
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : null))
    .then((body: unknown) => {
      if ((body as { listening?: unknown } | null)?.listening === true && access === 'off' && !localGaveUp) set('ready');
    })
    .catch(() => { /* not the dev or preview server: wait for Connect kit */ })
    .finally(() => { localChecking = false; });
}

/**
 * Before opening a bridge socket. `go`: open it now (and report the result). `wait`: another attempt is
 * in flight, a change notification follows. `off`: do not contact the bridge.
 */
export function beginBridgeAttempt(): 'go' | 'wait' | 'off' {
  if (access === 'open') return 'go';
  if (access === 'ready') { access = 'trying'; return 'go'; }
  if (access === 'trying') return 'wait';
  checkLocal();
  return 'off';
}

/** The socket opened: everyone else may connect now. */
export function bridgeOpened(): void {
  openSockets += 1;
  set('open');
}

/** The socket never opened: stop until the next request. */
export function bridgeFailed(): void {
  localGaveUp = true;
  set('off');
}

/** A socket that had opened closed on its own: allow one fresh attempt. */
export function bridgeDropped(): void {
  openSockets = Math.max(0, openSockets - 1);
  if (openSockets === 0 && access === 'open') set('ready');
}

/** A consumer unmounted before its first socket answered. Another can take its turn. */
export function bridgeCancelled(): void {
  if (access === 'trying') set('ready');
}

/** The user asked for a kit: allow one bridge attempt now. */
export function requestBridge(): void {
  localGaveUp = false;
  if (access === 'off') set('ready');
}

/** Called whenever access changes. */
export function subscribeBridgeAccess(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
