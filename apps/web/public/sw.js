/*
 * TOGETHER Science service worker.
 *
 * A school must keep running installed experiments when the internet or the authoring service is down.
 * - App shell: precached on install. The asset list is read from the built index.html and every hashed
 *   file it references, transitively (lazy pages, fixtures, styles), so no build plugin is needed.
 * - /assets/*: cache-first (file names are content-hashed, so a cached copy is never stale).
 * - /library/index.json: network-first, cached copy only when offline, so a new deploy's index is never
 *   paired with an old one's package files.
 * - /library/<id>-<version>.(json|tgpkg): cache-first (one name, one version), refetched when the page asks
 *   for a fresh copy (cache: 'reload' / 'no-cache'); kept across app updates so installed packages survive.
 * - /api/* and anything sent with credentials: never cached; always the network.
 *
 * The build version arrives as ?v=<entry hash> from register.ts. A new version installs in the background
 * and waits until the page asks it to take over (the "Update available" prompt), never a forced reload.
 */
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const SHELL_CACHE = `together-shell-${VERSION}`;
// Keep in sync with LIBRARY_CACHE in src/offline/register.ts.
const LIBRARY_CACHE = 'together-library-v1';
const KEEP = new Set([SHELL_CACHE, LIBRARY_CACHE]);

const SHELL_URL = '/';
const STATIC_EXTRAS = ['/favicon.svg', '/manifest.webmanifest'];
const ASSET_EXT = 'js|mjs|css|json|woff2?|ttf|png|jpe?g|svg|webp|avif|gif|wasm|glb|gltf|bin|hdr|ktx2|mp3|mp4|webm|ndjson|csv';
// Absolute or root-relative references: "/assets/x-HASH.js", "assets/x-HASH.js".
const ROOT_REF = new RegExp(`(?:^|[^\\w./-])/?assets/([\\w.-]+\\.(?:${ASSET_EXT}))(?=[^\\w.-]|$)`, 'g');
// Sibling references inside a built asset: "./x-HASH.js". Only names carrying a Vite hash are trusted.
const SIBLING_REF = new RegExp(`(?:^|[^\\w./-])\\./([\\w.-]*-[\\w-]{8}\\.(?:${ASSET_EXT}))(?=[^\\w.-]|$)`, 'g');

function referencedAssets(text, withSiblings) {
  const out = new Set();
  for (const m of text.matchAll(ROOT_REF)) out.add(`/assets/${m[1]}`);
  if (withSiblings) for (const m of text.matchAll(SIBLING_REF)) out.add(`/assets/${m[1]}`);
  for (const u of out) if (u.endsWith('.map')) out.delete(u);
  return out;
}

const isText = (url) => /\.(?:js|mjs|css)$/.test(url);

async function precacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  const shell = await fetch(SHELL_URL, { cache: 'reload' });
  if (!shell.ok) throw new Error(`App shell unavailable (HTTP ${shell.status})`);
  const html = await shell.clone().text();
  await cache.put(SHELL_URL, shell);

  // Breadth-first walk over the hashed files the shell needs, including lazily loaded pages.
  const seen = new Set();
  let frontier = [...referencedAssets(html, false)];
  const entry = new Set(frontier);
  while (frontier.length) {
    const next = [];
    await Promise.all(
      frontier.map(async (url) => {
        if (seen.has(url)) return;
        seen.add(url);
        let res;
        try {
          res = await fetch(url, { cache: 'reload' });
        } catch (e) {
          throw new Error(`Could not fetch ${url}: ${e}`); // network failure: retry install later
        }
        if (!res.ok) {
          // The entry files must exist. A crawled name that 404s was a false match, not part of the build.
          if (entry.has(url)) throw new Error(`Missing ${url} (HTTP ${res.status})`);
          return;
        }
        if (isText(url)) {
          const text = await res.clone().text();
          for (const ref of referencedAssets(text, true)) if (!seen.has(ref)) next.push(ref);
        }
        await cache.put(url, res);
      }),
    );
    frontier = next;
  }

  await Promise.all(
    STATIC_EXTRAS.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'reload' });
        if (res.ok) await cache.put(url, res);
      } catch {
        /* optional */
      }
    }),
  );

  // Best effort: the catalogue, so the library list shows offline even before anyone opens it.
  try {
    const res = await fetch('/library/index.json', { cache: 'reload' });
    if (cacheableLibraryResponse(res)) await (await caches.open(LIBRARY_CACHE)).put('/library/index.json', res);
  } catch {
    /* no catalogue published */
  }
}

self.addEventListener('install', (event) => {
  // No skipWaiting here: an update waits for the page's "Update available" prompt.
  event.waitUntil(precacheShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('together-') && !KEEP.has(n)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data && event.data.type === 'VERSION' && event.ports[0]) event.ports[0].postMessage(VERSION);
});

// A missing library file may come back as the SPA's index.html; never store that as a package.
function cacheableLibraryResponse(res) {
  return res && res.ok && res.type === 'basic' && !(res.headers.get('content-type') || '').includes('text/html');
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
  return res;
}

const libraryKey = (request) => new URL(request.url).pathname;

/** The page asked for a fresh copy (e.g. a manifest whose hash did not match the index). */
const wantsFresh = (request) => request.cache === 'reload' || request.cache === 'no-cache' || request.cache === 'no-store';

async function libraryNetworkFirst(request) {
  const cache = await caches.open(LIBRARY_CACHE);
  try {
    const res = await fetch(request);
    if (cacheableLibraryResponse(res)) await cache.put(libraryKey(request), res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(libraryKey(request), { ignoreVary: true });
    if (hit) return hit;
    throw e;
  }
}

async function libraryCacheFirst(request) {
  if (wantsFresh(request)) return libraryNetworkFirst(request);
  const cache = await caches.open(LIBRARY_CACHE);
  const hit = await cache.match(libraryKey(request), { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (cacheableLibraryResponse(res)) await cache.put(libraryKey(request), res.clone());
  return res;
}

/** Built package files: /library/<id>-<x.y.z>.json or .tgpkg. Everything else under /library/ is mutable. */
const VERSIONED_LIBRARY_FILE = /^\/library\/[a-z0-9.-]+-\d+\.\d+\.\d+\.(?:json|tgpkg)$/;

async function appShell(request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(SHELL_URL, { ignoreVary: true });
  if (hit) return hit;
  return fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  if (path === '/api' || path.startsWith('/api/')) return; // never cached
  if (path === '/sw.js') return;
  if (request.headers && typeof request.headers.has === 'function' && (request.headers.has('authorization') || request.headers.has('x-api-key'))) return;

  // Page navigations get the app shell; a direct visit to a file (e.g. a .json) is not a page.
  if (request.mode === 'navigate' && !/\.[a-z0-9]+$/i.test(path)) {
    event.respondWith(appShell(request));
    return;
  }
  if (path.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }
  if (path.startsWith('/library/')) {
    event.respondWith(VERSIONED_LIBRARY_FILE.test(path) ? libraryCacheFirst(request) : libraryNetworkFirst(request));
    return;
  }
  if (STATIC_EXTRAS.includes(path)) event.respondWith(cacheFirst(request, SHELL_CACHE));
});
