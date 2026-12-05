// Service worker registration: installed experiments keep running with no network.
// The worker (public/sw.js) is versioned by the hash of the built entry script, passed as ?v=.
// A new build installs in the background; the page switches over only when someone presses "Update".

/** Must match LIBRARY_CACHE in public/sw.js. Installed packages live here across app updates. */
export const LIBRARY_CACHE = 'together-library-v1';

const SW_URL = '/sw.js';
const CHECK_EVERY_MS = 60 * 60 * 1000;

// --- Update state (read by OfflineBadge) ---------------------------------------------------------

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();
const setWaiting = (w: ServiceWorker | null) => {
  waiting = w;
  listeners.forEach((l) => l());
};

export const subscribeUpdate = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** True when a newer version is installed and waiting for the page to switch over. */
export const getUpdateReady = () => waiting !== null;

let switching = false;
/** Activate the waiting version, then reload once it controls the page. */
export function applyUpdate() {
  if (!waiting) return;
  switching = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

// --- Versions ------------------------------------------------------------------------------------

/** "index-22wGdtfA" from <script type="module" src="/assets/index-22wGdtfA.js">. */
export function entryVersion(html: string): string | undefined {
  const m = /<script[^>]+type="module"[^>]*\ssrc="\/assets\/([\w.-]+)\.js"/i.exec(html);
  return m?.[1];
}

function pageVersion(): string | undefined {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
  return s ? entryVersion(s.outerHTML) : undefined;
}

/** The version the server is publishing now; undefined when offline or unreadable. */
async function serverVersion(): Promise<string | undefined> {
  try {
    const res = await fetch('/', { cache: 'no-store', headers: { accept: 'text/html' } });
    return res.ok ? entryVersion(await res.text()) : undefined;
  } catch {
    return undefined;
  }
}

function canRegister(): boolean {
  if (!import.meta.env.PROD || typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
  const { protocol, hostname } = window.location;
  return protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function ensureManifestLink() {
  if (document.querySelector('link[rel="manifest"]')) return;
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = '/manifest.webmanifest';
  document.head.appendChild(link);
}

function watch(reg: ServiceWorkerRegistration) {
  const track = (w: ServiceWorker | null) => {
    if (!w) return;
    const onState = () => {
      // An installed worker with an existing controller is an update; without one it is the first install.
      if (w.state === 'installed' && navigator.serviceWorker.controller) setWaiting(w);
      if (w.state === 'redundant' && waiting === w) setWaiting(null);
    };
    w.addEventListener('statechange', onState);
    onState();
  };
  if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
  track(reg.installing);
  reg.addEventListener('updatefound', () => track(reg.installing));
}

let started = false;

/**
 * Register the offline service worker. Production builds only, on https or localhost; a no-op otherwise.
 * Safe to call more than once.
 */
export function registerOffline(): void {
  if (typeof document === 'undefined') return;
  ensureManifestLink();
  if (!import.meta.env.PROD) {
    // Development never runs the worker; drop one left over on this origin so it cannot serve stale files.
    void navigator.serviceWorker?.getRegistrations?.().then((regs) => regs.forEach((r) => r.active?.scriptURL.includes(SW_URL) && void r.unregister())).catch(() => {});
    return;
  }
  if (started || !canRegister()) return;
  started = true;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (switching) window.location.reload();
  });

  const register = async () => {
    // Prefer the server's current build so a cached shell still learns about new versions.
    const v = (await serverVersion()) ?? pageVersion() ?? 'dev';
    try {
      const reg = await navigator.serviceWorker.register(`${SW_URL}?v=${encodeURIComponent(v)}`, { scope: '/' });
      watch(reg);
    } catch (e) {
      console.warn('Offline support unavailable:', e);
    }
  };

  const start = () => {
    void register();
    window.addEventListener('online', () => void register());
    window.setInterval(() => {
      if (navigator.onLine) void register();
    }, CHECK_EVERY_MS);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
