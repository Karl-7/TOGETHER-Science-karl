// Honest offline readiness for one experiment: what is actually stored on this device, checked in the
// caches and the workspace, not inferred from a service worker being present. First-time offline use
// and cloud authoring offline are not possible, and this never claims them.
import { useEffect, useState } from 'react';
import type { ResolvedManifest } from '../library/data/manifests';
import { LIBRARY_CACHE } from './register';
import { ensurePackageOffline } from './packages';

export type OfflineCheckId = 'build' | 'worker' | 'app' | 'experiment' | 'catalog' | 'storage';

export interface OfflineCheck {
  id: OfflineCheckId;
  ok: boolean;
  /** Plain-language detail for the advanced view. */
  detail: string;
}

export interface OfflineReadiness {
  /**
   * ready        everything this experiment needs to open and run in Rehearsal is stored on this device
   * not-ready    something required is missing (see checks); `canFix` says whether ensureOffline can fetch it now
   * unsupported  this browser cannot keep the app offline (no service worker or Cache Storage)
   * development  offline support only runs in the production build
   */
  state: 'ready' | 'not-ready' | 'unsupported' | 'development';
  checks: OfflineCheck[];
  /** True when going online and calling ensureOffline(resolved) would make it ready. */
  canFix: boolean;
  /** The browser may clear stored data under storage pressure unless persistent storage is granted. */
  persistentStorage?: boolean;
  /** Bytes used and available for this site, when the browser reports them. */
  quota?: { usage: number; quota: number };
}

export interface ReadinessEnv {
  prod: boolean;
  hasWorkerApi: boolean;
  controller: boolean;
  caches?: Pick<CacheStorage, 'keys' | 'open'>;
  /** Asset URLs of the page that is running (its entry script and styles). */
  pageAssets: string[];
  persisted?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
}

function browserEnv(): ReadinessEnv {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const assets = typeof document !== 'undefined'
    ? [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[type="module"][src*="/assets/"], link[rel="stylesheet"][href*="/assets/"]')]
      .map((el) => new URL((el as HTMLScriptElement).src || (el as HTMLLinkElement).href).pathname)
    : [];
  return {
    prod: import.meta.env.PROD,
    hasWorkerApi: Boolean(nav && 'serviceWorker' in nav) && typeof caches !== 'undefined',
    controller: Boolean(nav?.serviceWorker?.controller),
    ...(typeof caches !== 'undefined' ? { caches } : {}),
    pageAssets: assets,
    ...(nav?.storage?.persisted ? { persisted: () => nav.storage.persisted() } : {}),
    ...(nav?.storage?.estimate ? { estimate: () => nav.storage.estimate() } : {}),
  };
}

async function inAnyShellCache(c: Pick<CacheStorage, 'keys' | 'open'>, urls: string[]): Promise<boolean> {
  const names = (await c.keys()).filter((n) => n.startsWith('together-shell-'));
  for (const name of names) {
    const cache = await c.open(name);
    const hits = await Promise.all(['/', ...urls].map((u) => cache.match(u, { ignoreVary: true })));
    if (hits.every(Boolean)) return true;
  }
  return false;
}

/** Checks what is stored for one resolved experiment. Never throws. */
export async function checkOfflineReadiness(r: ResolvedManifest, env: ReadinessEnv = browserEnv()): Promise<OfflineReadiness> {
  if (!env.prod) return { state: 'development', checks: [{ id: 'build', ok: false, detail: 'Offline use works in the installed production build, not the development server.' }], canFix: false };
  if (!env.hasWorkerApi || !env.caches) return { state: 'unsupported', checks: [{ id: 'worker', ok: false, detail: 'This browser cannot keep the app available offline.' }], canFix: false };
  const checks: OfflineCheck[] = [];
  const c = env.caches;
  try {
    checks.push({ id: 'worker', ok: env.controller, detail: env.controller ? 'The offline worker is active for this page.' : 'The offline worker is not active yet; reload once while online.' });
    const app = await inAnyShellCache(c, env.pageAssets);
    checks.push({ id: 'app', ok: app, detail: app ? 'The app is stored on this device.' : 'The app is not fully stored yet; keep this page open online until it is.' });

    if (r.origin === 'builtin') {
      const lib = await c.open(LIBRARY_CACHE);
      const json = r.packageUrl ? r.packageUrl.replace(/\.tgpkg$/, '.json') : undefined;
      const [index, manifest, pkg] = await Promise.all([
        lib.match('/library/index.json', { ignoreVary: true }),
        json ? lib.match(json, { ignoreVary: true }) : Promise.resolve(undefined),
        r.packageUrl ? lib.match(r.packageUrl, { ignoreVary: true }) : Promise.resolve(undefined),
      ]);
      const installed = Boolean(r.installed);
      checks.push({ id: 'catalog', ok: Boolean(index) || installed, detail: index ? 'The library list is stored.' : installed ? 'Installed in this workspace.' : 'The library list is not stored.' });
      const stored = Boolean(manifest && pkg) || installed;
      checks.push({ id: 'experiment', ok: stored, detail: stored ? `${r.identity.key} is stored on this device.` : `${r.identity.key} is not stored on this device yet. Install it while online.` });
    } else if (r.origin === 'installed' || r.origin === 'fork') {
      checks.push({ id: 'experiment', ok: true, detail: `${r.identity.key} is installed in this workspace.` });
    } else {
      // Drafts live in this browser's storage; repo sources are part of the stored app.
      checks.push({ id: 'experiment', ok: true, detail: r.origin === 'draft' ? 'The draft is saved in this browser.' : 'Bundled with the app.' });
    }
  } catch (e) {
    checks.push({ id: 'storage', ok: false, detail: `Stored files could not be checked (${e instanceof Error ? e.message : String(e)}).` });
  }

  let persistentStorage: boolean | undefined;
  let quota: { usage: number; quota: number } | undefined;
  try {
    persistentStorage = env.persisted ? await env.persisted() : undefined;
    const est = env.estimate ? await env.estimate() : undefined;
    if (est?.quota) quota = { usage: est.usage ?? 0, quota: est.quota };
  } catch {
    /* not reported */
  }
  if (quota && quota.quota - quota.usage < 5 * 1024 * 1024) {
    checks.push({ id: 'storage', ok: false, detail: 'This device is almost out of storage for the app; free some space or remove unused packages.' });
  }

  const ready = checks.every((x) => x.ok);
  const canFix = !ready && checks.every((x) => x.ok || x.id === 'experiment' || x.id === 'catalog' || x.id === 'app' || x.id === 'worker');
  return { state: ready ? 'ready' : 'not-ready', checks, canFix, ...(persistentStorage !== undefined ? { persistentStorage } : {}), ...(quota ? { quota } : {}) };
}

/** Stores what a resolved experiment needs offline (built-in package files and the library list). */
export async function ensureOffline(r: ResolvedManifest): Promise<OfflineReadiness> {
  if (r.origin === 'builtin' && r.packageUrl) {
    await ensurePackageOffline(r.packageUrl);
    try {
      if (typeof caches !== 'undefined') {
        const res = await fetch('/library/index.json', { cache: 'no-cache' });
        if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) await (await caches.open(LIBRARY_CACHE)).put('/library/index.json', res);
      }
    } catch {
      /* offline: the readiness check reports it */
    }
  }
  return checkOfflineReadiness(r);
}

/** Asks the browser not to clear this site's data under storage pressure. Returns whether it is granted. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return typeof navigator !== 'undefined' && navigator.storage?.persist ? await navigator.storage.persist() : false;
  } catch {
    return false;
  }
}

/** Hook: readiness for a resolved experiment; re-checks when the connection or worker changes. */
export function useOfflineReadiness(r: ResolvedManifest | undefined): OfflineReadiness | undefined {
  const [state, setState] = useState<OfflineReadiness | undefined>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => setTick((t) => t + 1);
    window.addEventListener('online', bump);
    window.addEventListener('offline', bump);
    navigator.serviceWorker?.addEventListener?.('controllerchange', bump);
    return () => {
      window.removeEventListener('online', bump);
      window.removeEventListener('offline', bump);
      navigator.serviceWorker?.removeEventListener?.('controllerchange', bump);
    };
  }, []);
  const key = r ? `${r.origin}:${r.identity.key}:${r.identity.manifestHash}:${r.installed ? 1 : 0}` : '';
  useEffect(() => {
    if (!r) return setState(undefined);
    let live = true;
    void checkOfflineReadiness(r).then((x) => live && setState(x));
    return () => {
      live = false;
    };
  }, [key, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
