# Deploying TOGETHER Science

The hosted site is the public, read-only and rehearsal experience: browse the library, run experiments on recorded or synthetic data (always labelled), and use the authoring studio. The device-connected mode, where the page reads a real Atech board, runs locally (see below).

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
| `ANTHROPIC_API_KEY` | Key for the authoring endpoint (`api/author.ts`). Server-side only; never exposed to the browser. |
| `AUTHORING_DAILY_CAP_USD` | Hard daily spend cap for authoring calls, in US dollars. Set a small value. |
| `AUTHORING_OFF` | Set to `1` to disable the authoring endpoint entirely (the rest of the site keeps working). |

Without a key the site still works; authoring simply reports itself as unavailable. CI runs with these blank.

## Install scripts

`npm ci` must run esbuild's install step (Vite needs the esbuild binary). The root `package.json` lists the esbuild versions under `allowScripts`, which npm 11 uses to gate install scripts; npm 10 runs them by default. A clean `npm ci` followed by `npx esbuild --version` was verified in a fresh copy.

## Headers

`vercel.json` sets a Content-Security-Policy (self, `blob:`/`data:` images, `connect-src` self plus the local bridge `ws://127.0.0.1:8787` and local feed `http://127.0.0.1:8766`), `Permissions-Policy: serial=(self)` for Web Serial, long immutable caching for `/assets/*`, and a short cache with revalidation for `/library/*`. The SPA rewrite excludes `/api/*`, `/library/*` and `/assets/*`.

## Device-connected mode and the hosted site

Run the bridge and the web app locally to use a board (`npm run bridge`, `npm run dev`). From the hosted https page, connecting to `ws://127.0.0.1:8787` or `http://127.0.0.1:8766` relies on browsers treating loopback addresses as secure contexts. Chromium-based browsers and Firefox allow this; Safari blocks it. The feed must also send CORS headers allowing the site's origin. This could not be exercised against a live deployment from here, so confirm it once on the real URL with the bridge running. Web Serial (USB) works directly from https in Chromium browsers with no bridge.
