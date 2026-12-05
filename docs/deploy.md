# Deploying TOGETHER Science

> Parts of this page describe the retired library and authoring studio (`api/author.ts`, `ANTHROPIC_API_KEY` for authoring). The current platform is mapped in [AGENTS.md](../AGENTS.md).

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

`vercel.json` sets a Content-Security-Policy (self, `blob:`/`data:` images, `connect-src` self plus the local bridge `ws://127.0.0.1:8787`), `Permissions-Policy: serial=(self)` for Web Serial, long immutable caching for `/assets/*`, and a short cache with revalidation for `/library/*`. The SPA rewrite excludes `/api/*`, `/library/*` and `/assets/*`.

Redirects run before Vercel looks for a file. The retired `/library` page, and any `/library/` path that is not a `.json` or `.tgpkg` file, redirect to `/` (307). The library data files stay reachable, and a missing one returns 404 rather than the app shell. `scripts/vercel-routes.test.ts` checks these rules.

## Device-connected mode and the hosted site

Web Serial (USB) works directly from the https site in desktop Chromium browsers, with no bridge. For other desktop browsers, run the bridge on the computer the board is plugged into (`npm run bridge`). A hosted https page reaching `ws://127.0.0.1:8787` relies on the browser treating loopback addresses as secure contexts, which Chromium-based browsers and Firefox do and Safari does not. The bridge accepts browser connections only from its origin allowlist, so a self-hosted copy adds its own address with `--allow-origin https://your-site`. The hosted site only contacts the bridge after the user presses Connect kit, so a visitor without a kit sees no local network prompt ([SENSORS.md](SENSORS.md#when-the-app-connects-to-the-bridge)).

## Authoring endpoint: limits and build

`/api/author` drafts a manifest with a hosted model, then runs the compiler on the draft and returns its report with it. Safeguards, all set through the environment variables above:

- `AUTHORING_OFF=1` switches it off; without `ANTHROPIC_API_KEY` it reports itself unavailable. Either way the Studio falls back to manual authoring.
- `AUTHORING_DAILY_CAP_USD` (default 2) caps spend per server instance per UTC day, reserving each call's worst case before it starts. Serverless platforms can run several instances at once, so this is a safety net, not the real ceiling. **The real cap is the spend limit set on the API key at the provider.** Set that limit before adding the key.
- Each client IP gets 10 drafts a minute and 60 a day (`AUTHORING_RATE_PER_MIN`, `AUTHORING_RATE_PER_DAY`). The IP is read from `x-vercel-forwarded-for`, which the Vercel edge sets and clients cannot supply.
- Requests must be `application/json` (415 otherwise) and come from the site's own origin or one listed in `AUTHORING_ALLOWED_ORIGINS` (403 otherwise). Intents are capped at 1,000 characters. Only the teacher's intent, the station profile and the teacher's own base manifest are sent, with provenance and status removed first.

The functions in `api/` import one bundled module, `api/_lib/handlers.mjs`, because the workspace packages are TypeScript that Node cannot load directly. Rebuild it after changing `packages/authoring`, `compiler`, `operators` or `protocol`:

```
node api/_build.mjs
```
