/**
 * When the app may contact the local sensor bridge (ws://127.0.0.1:8787).
 *
 * A page that knocks on a loopback port it cannot reach logs a refused connection, and a public site doing
 * so can make the browser ask the visitor for local network access. So a visit without a kit stays quiet:
 *   - on any site, the bridge is contacted once the user asks for a kit (Connect kit), for the rest of the visit;
 *   - on a page served from this computer (the dev server or `vite preview`), the server is asked first
 *     whether the bridge is listening, and the app connects on its own only when it is.
 */

/** Same-origin endpoint added by the dev and preview servers (apps/web/vite.config.ts). */
export const LOCAL_BRIDGE_CHECK_URL = '/__bridge-status';
const RECHECK_AFTER_MS = 5000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

let requested = false;
let localListening = false;
let localCheckedAt = -Infinity;
let localChecking = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** True when the page itself is served from this computer. */
export function servedLocally(hostname: string = typeof location === 'undefined' ? '' : location.hostname): boolean {
  const h = hostname.toLowerCase();
  return LOCAL_HOSTS.has(h) || h.endsWith('.localhost');
}

/** Asks the local server, same origin and so without console noise, whether the bridge is listening. */
function checkLocal(): void {
  if (localListening || localChecking || !servedLocally() || typeof fetch === 'undefined') return;
  if (Date.now() - localCheckedAt < RECHECK_AFTER_MS) return;
  localChecking = true;
  localCheckedAt = Date.now();
  fetch(LOCAL_BRIDGE_CHECK_URL, { cache: 'no-store' })
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : null))
    .then((body: unknown) => {
      if ((body as { listening?: unknown } | null)?.listening === true) {
        localListening = true;
        notify();
      }
    })
    .catch(() => { /* not the dev or preview server: wait for Connect kit */ })
    .finally(() => { localChecking = false; });
}

/** May the bridge be contacted now? On a local page this also starts the quiet check. */
export function bridgeAllowed(): boolean {
  if (requested || localListening) return true;
  checkLocal();
  return false;
}

/** The user asked for a kit: look for the bridge for the rest of this visit. */
export function requestBridge(): void {
  if (requested) return;
  requested = true;
  notify();
}

/** Called whenever the bridge becomes allowed. */
export function subscribeBridgeAccess(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
