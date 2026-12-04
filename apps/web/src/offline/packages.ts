// Explicit offline copies of library packages, made when a teacher installs one.
import { LIBRARY_CACHE } from './register';

export interface OfflineCopyResult {
  ok: boolean;
  /** Paths now stored for offline use. */
  cached: string[];
  error?: string;
}

/** Resolve a package href ("library/x-1.0.0.tgpkg" or "/library/...") to a same-origin /library/ path. */
export function libraryPath(href: string, origin = globalThis.location?.origin ?? 'http://localhost'): string | undefined {
  try {
    const url = new URL(href, `${origin}/`);
    if (url.origin !== origin || !url.pathname.startsWith('/library/')) return undefined;
    return url.pathname;
  } catch {
    return undefined;
  }
}

/** The manifest the build writes beside each package: x-1.0.0.tgpkg -> x-1.0.0.json. */
export function companionPaths(path: string): string[] {
  return path.endsWith('.tgpkg') ? [path, path.replace(/\.tgpkg$/, '.json')] : [path];
}

const storable = (res: Response) => res.ok && !(res.headers.get('content-type') ?? '').includes('text/html');

/**
 * Store a library package (and its manifest) in the offline cache so it runs with no network.
 * The service worker serves it from the same cache.
 */
export async function ensurePackageOffline(href: string): Promise<OfflineCopyResult> {
  const path = libraryPath(href);
  if (!path) return { ok: false, cached: [], error: 'Only packages from this library can be kept offline.' };
  if (typeof caches === 'undefined') return { ok: false, cached: [], error: 'This browser cannot keep files offline.' };
  try {
    const cache = await caches.open(LIBRARY_CACHE);
    const [main, ...extras] = companionPaths(path);
    const res = await fetch(main!, { cache: 'reload' });
    if (!storable(res)) return { ok: false, cached: [], error: `Package not available (HTTP ${res.status}).` };
    await cache.put(main!, res);
    const cached = [main!];
    for (const extra of extras) {
      try {
        const r = await fetch(extra, { cache: 'reload' });
        if (storable(r)) {
          await cache.put(extra, r);
          cached.push(extra);
        }
      } catch {
        /* the package itself is stored; the companion manifest is optional */
      }
    }
    return { ok: true, cached };
  } catch (e) {
    return { ok: false, cached: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** True when the package is already stored for offline use. */
export async function isPackageOffline(href: string): Promise<boolean> {
  const path = libraryPath(href);
  if (!path || typeof caches === 'undefined') return false;
  return Boolean(await (await caches.open(LIBRARY_CACHE)).match(path));
}
