#!/usr/bin/env node
// Local API server: serves the handlers behind the Vercel functions in api/ on http://127.0.0.1:5190.
// The web dev server proxies /api here. Environment comes from .env.local at the repo root (never printed).
// Usage: node scripts/api-dev.mjs
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'tsx/esm/api';

const root = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.API_PORT ?? 5190);
const MAX_BODY_BYTES = 256 * 1024;

/** Minimal .env parser: KEY=VALUE lines, optional quotes, # comments. Existing environment wins. */
function loadEnvFile(path) {
  if (!existsSync(path)) return [];
  const loaded = [];
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
    loaded.push(m[1]);
  }
  return loaded;
}

const loaded = loadEnvFile(`${root}.env.local`);
register();

// The same handlers the Vercel functions serve, loaded from source so edits apply on restart without a bundle step.
const { authorHttpHandler, healthHttpHandler } = await import(pathToFileURL(`${root}packages/authoring/src/http.ts`).href);
const { createLabHttpHandler } = await import(pathToFileURL(`${root}packages/labgen/src/http.ts`).href);
const { communityHttpHandler, communityStarHttpHandler, communityReportHttpHandler } = await import(pathToFileURL(`${root}packages/community/src/http.ts`).href);
const routes = {
  '/api/author': (req, res) => authorHttpHandler(req, res, process.env),
  '/api/create-lab': (req, res) => createLabHttpHandler(req, res, process.env),
  '/api/health': (req, res) => healthHttpHandler(req, res, process.env),
  '/api/labs': (req, res) => communityHttpHandler(req, res, process.env),
  '/api/labs/star': (req, res) => communityStarHttpHandler(req, res, process.env),
  '/api/labs/report': (req, res) => communityReportHttpHandler(req, res, process.env),
};

/** Adapt Node's req/res to the subset of VercelRequest/VercelResponse the handlers use. */
function vercelResponse(res) {
  return Object.assign(res, {
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(value) {
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(value));
      return res;
    },
  });
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('too large'), { code: 'TOO_LARGE' });
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return undefined;
  return JSON.parse(text);
}

const server = createServer(async (req, res) => {
  const t0 = Date.now();
  const vres = vercelResponse(res);
  const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\/+$/, '');
  const handler = routes[path];
  if (!handler) return vres.status(404).json({ error: 'not-found' });
  try {
    req.body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : undefined;
  } catch (err) {
    const tooLarge = err && err.code === 'TOO_LARGE';
    return vres.status(tooLarge ? 413 : 400).json({ error: 'invalid-request', message: tooLarge ? 'Body too large.' : 'The body must be JSON.' });
  }
  try {
    await handler(req, vres);
  } catch (err) {
    console.error(`api-dev: handler failed (${err instanceof Error ? err.name : 'unknown'})`);
    if (!res.headersSent) vres.status(500).json({ error: 'internal' });
  }
  console.log(`${req.method} ${path} ${res.statusCode} ${Date.now() - t0} ms`);
});

server.listen(PORT, '127.0.0.1', () => {
  const key = process.env.ANTHROPIC_API_KEY ? 'set' : 'not set';
  const search = process.env.TAVILY_API_KEY ? 'set' : 'not set';
  const community = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL ? 'redis' : 'memory';
  console.log(`API dev server on http://127.0.0.1:${PORT} (.env.local: ${loaded.length ? `${loaded.length} vars` : 'not found'}; authoring key ${key}; search key ${search}; community store ${community})`);
});
