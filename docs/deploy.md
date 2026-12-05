# Deploying TOGETHER Science

The hosted site is the public, read-only and rehearsal experience: the labs, the Creator and the starter pack. The device-connected mode, where the page reads a real Atech board, runs locally (see below).

## Deploy on Vercel

1. In Vercel choose **Add New > Project** and import `https://github.com/FIXATHON26/TOGETHER-Science`.
2. Leave the framework preset as "Other". `vercel.json` already sets everything:
   install `npm ci`, build `npm run build` (packs `experiments/*` into `apps/web/public/library`, then builds the web app), output `apps/web/dist`.
3. Add the environment variables below (Production and Preview), then deploy.
4. Verify the live site:

   ```
   node scripts/check-deploy.mjs https://<your-project>.vercel.app
   ```

   It checks `index.html`, the hashed JS bundle, `/library/index.json` and `/api/health`, and prints the bundle hash. Run it again after a redeploy: a changed hash means the new build is being served.

## Environment variables

| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Key for the lab assistant (`api/create-lab.ts`). Server-side only; never exposed to the browser. |
| `LABGEN_DAILY_CALLS` | Most lab-assistant calls per server instance per UTC day (default 200). |
| `LABGEN_MAX_USD` | Most one lab request may cost, in US dollars (default 5). |
| `LABGEN_OFF` | Set to `1` to disable the lab assistant (the rest of the site keeps working). |

Without a key the site still works; the lab assistant reports itself as unavailable (GET `/api/create-lab`). CI runs with these blank.

## Install scripts

`npm ci` must run esbuild's install step (Vite needs the esbuild binary). The root `package.json` lists the esbuild versions under `allowScripts`, which npm 11 uses to gate install scripts; npm 10 runs them by default. A clean `npm ci` followed by `npx esbuild --version` was verified in a fresh copy.

## Headers

`vercel.json` sets a Content-Security-Policy (self, `blob:`/`data:` images, `connect-src` self plus the local bridge `ws://127.0.0.1:8787`), `Permissions-Policy: serial=(self)` for Web Serial, long immutable caching for `/assets/*`, and a short cache with revalidation for `/library/*`. The SPA rewrite excludes `/api/*`, `/library/*` and `/assets/*`.

Redirects run before Vercel looks for a file. The retired `/library` page, and any `/library/` path that is not a `.json` or `.tgpkg` file, redirect to `/` (307). The library data files stay reachable, and a missing one returns 404 rather than the app shell. `scripts/vercel-routes.test.ts` checks these rules.

## Device-connected mode and the hosted site

Web Serial (USB) works directly from the https site in desktop Chromium browsers, with no bridge. For other desktop browsers, run the bridge on the computer the board is plugged into (`npm run bridge`). A hosted https page reaching `ws://127.0.0.1:8787` relies on the browser treating loopback addresses as secure contexts, which Chromium-based browsers and Firefox do and Safari does not. The bridge accepts browser connections only from its origin allowlist, so a self-hosted copy adds its own address with `--allow-origin https://your-site`. The hosted site only contacts the bridge after the user presses Connect kit, so a visitor without a kit sees no local network prompt ([SENSORS.md](SENSORS.md#when-the-app-connects-to-the-bridge)).

## Function bundles

The functions in `api/` import bundled modules under `api/_lib/`, because the workspace packages are TypeScript that Node cannot load directly. `npm run build` rebuilds them; after changing `packages/labgen` or `packages/community` alone:

```
node api/_build.mjs
```
