# Offline check: installed experiments with no network (5 Dec 2026)

**Result: pass.** With the network switched off *and* the web server stopped, `/` and
`/lab/mechanics.pendulum-period` reloaded and rendered from the service worker. A rehearsal trial
recorded and analysed: period **1.42 s ± 0.02 (5 cycles)**, theory 1.42 s, "Agrees with theory within the
uncertainty (0.2 % apart)".

## Setup

- Build: `npm run build -w @together/web` (output in `apps/web/dist`, including `sw.js` and
  `manifest.webmanifest` from `public/`). Entry script `assets/index-CILI7h6w.js`.
- Server: `npx vite preview --port 5181 --strictPort` in `apps/web`.
- Browser: Playwright Chromium (headless), `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`,
  viewport 1400 x 900, a fresh context (no earlier service worker or caches).

## Steps

1. Open `http://localhost:5181/` and wait for `load`.
2. Register the worker the way `registerOffline()` does: read the entry script hash from `/` and call
   `navigator.serviceWorker.register('/sw.js?v=index-CILI7h6w', { scope: '/' })`, then wait for
   `navigator.serviceWorker.ready` and a controller. (This build does not call `registerOffline()` from
   `main.tsx` yet, so the check registered it in the page.)
   - Active worker: `/sw.js?v=index-CILI7h6w`, page controlled.
   - Caches: `together-shell-index-CILI7h6w` with **103** entries (shell, every hashed asset reachable
     from `index.html` including lazy pages, scene chunk and bundled fixtures, favicon, manifest);
     `together-library-v1` with 1 entry (`/library/index.json`).
3. `context.setOffline(true)`, then **stop the preview server** and confirm `http://localhost:5181/` no
   longer answers, so nothing can come from the network even if offline emulation missed a request.
4. `page.reload()` on `/`: `navigator.onLine === false`, title "TOGETHER Science", Home renders with
   heading "Real experiments. Real measurements. Every classroom." Screenshot:
   `2026-12-05-offline-home.png`.
5. `page.goto('/lab/mechanics.pendulum-period')`, then `page.reload()`: the Lab renders with heading
   "How does length set a pendulum's period?" and the 3D pendulum scene.
6. In the Lab: Station → **Rehearsal**; commit a prediction; set *Pendulum length L* = 0.50 m;
   **Record**, wait 9 s, **Stop**.
   - "Trial 1 result": *Period from every second pass 1.42 s ± 0.02 (5 cycles)*; *Theory 1.42 s. Agrees
     with theory within the uncertainty (0.2 % apart).* Scene readout: measured 1.420 s, predicted
     1.418 s, residual +0.002 s. Screenshot: `2026-12-05-offline-lab.png`.
7. `page.goto('/library')`: the Library page renders its catalogue and filters offline.

## Bug found and fixed during the check

The first run served the shell offline but the entry script and stylesheet failed: the server sends
`Vary: Origin`, and the page loads them with `crossorigin` (an `Origin` header) while the install step
fetched them without one, so `cache.match` missed. `sw.js` now matches with `ignoreVary: true`; the
second run passed.

## Remaining network dependencies

- **Authoring assist** (`/api/author` in the Studio) needs the network by design; `/api/*` is never cached.
- **Live instruments**: the local bridge (`ws://127.0.0.1:8787`) and the local sensor feed
  (`http://127.0.0.1:8766`) run on the classroom computer, so they work without internet. The offline
  emulation in this check blocked them, which is expected.
- **`/library/<id>.json` lookups** fail offline (11 requests in this run). The build writes
  `/library/<id>-<version>.json`, so those requests miss online too; the Lab and Library fall back to
  the experiments bundled in the app, which is why everything still rendered. The lookup should use the
  versioned file name (or the index's `href`).
- **First visit must be online.** The worker installs on the first online load. A teacher-installed
  package is stored for offline use when the install calls `ensurePackageOffline(href)`; a package that
  was only browsed is cached the first time it is fetched.
