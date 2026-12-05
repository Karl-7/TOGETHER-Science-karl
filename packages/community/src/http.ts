/**
 * HTTP handlers for the community gallery, written against the slice of the Node/Vercel request and response
 * objects they use. The Vercel functions in api/ and the local dev server serve them.
 *
 * GET  /api/labs?sort=stars|new&q=&topic=&cursor=  -> {labs: [{id, spec, author, stars, createdAt}], next}
 * GET  /api/labs?id=X                              -> one lab
 * GET  /api/labs?health=1                          -> {store: 'memory'|'redis', available}
 * POST /api/labs {spec, author?}                   -> 201 {id}
 * POST /api/labs/star {id, on}  (header x-device)  -> {id, stars, on}
 */
import { MAX_BODY_BYTES, defaultStore, handleGet, handlePublish, handleStar, type CommunityEnv, type ListQuery, type Result } from './handler';
import type { CommunityStore } from './store';

type Headers = Record<string, string | string[] | undefined>;

export interface HttpRequest {
  method?: string;
  url?: string;
  headers: Headers;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export interface HttpResponse {
  status(code: number): HttpResponse;
  setHeader(name: string, value: string): unknown;
  json(value: unknown): unknown;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

export function clientIp(headers: Headers, socketAddress?: string): string {
  const hop = (v: string | string[] | undefined) => first(v)?.split(',')[0]?.trim() || undefined;
  return hop(headers['x-vercel-forwarded-for']) ?? hop(headers['x-forwarded-for']) ?? first(headers['x-real-ip']) ?? socketAddress ?? 'unknown';
}

const isLoopback = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';

/** Same-origin check for browser requests; requests without Origin or Sec-Fetch-Site are not from a browser page. */
export function originAllowed(headers: Headers, allowlist: string[]): boolean {
  const site = first(headers['sec-fetch-site']);
  const origin = first(headers.origin);
  const host = first(headers['x-forwarded-host']) ?? first(headers.host);
  if (origin && origin !== 'null') {
    try {
      const o = new URL(origin);
      if (allowlist.includes(o.origin)) return true;
      if (host && o.host === host) return site === undefined || site === 'same-origin';
      // Local development: the web dev server proxies /api to the API server on another loopback port.
      if (host && isLoopback(o.hostname) && isLoopback(host.replace(/:\d+$/, ''))) return true;
    } catch {
      return false;
    }
    return false;
  }
  return site === undefined || site === 'same-origin';
}

const allowedOrigins = (env: CommunityEnv) =>
  (env.COMMUNITY_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

function readQuery(req: HttpRequest): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  if (req.url) {
    try {
      new URL(req.url, 'http://localhost').searchParams.forEach((v, k) => (out[k] = v));
    } catch {
      /* ignore */
    }
  }
  for (const [k, v] of Object.entries(req.query ?? {})) if (out[k] === undefined) out[k] = Array.isArray(v) ? v[0] : v;
  return out;
}

function send(res: HttpResponse, r: Result): void {
  if (r.retryAfterS) res.setHeader('Retry-After', String(r.retryAfterS));
  res.status(r.status).json(r.body);
}

/** Checks shared by both POST routes. Returns the parsed body, or answers and returns undefined. */
function postBody(req: HttpRequest, res: HttpResponse, env: CommunityEnv): { body: unknown } | undefined {
  if (!/^application\/json\s*(;|$)/i.test(first(req.headers['content-type']) ?? '')) {
    res.status(415).json({ error: 'unsupported-media-type', message: 'Send the request as application/json.' });
    return undefined;
  }
  if (!originAllowed(req.headers, allowedOrigins(env))) {
    res.status(403).json({ error: 'forbidden-origin', message: 'Requests must come from this site.' });
    return undefined;
  }
  let size = 0;
  let body: unknown;
  try {
    if (typeof req.body === 'string') {
      size = req.body.length;
      body = JSON.parse(req.body);
    } else {
      body = req.body;
      size = body === undefined ? 0 : JSON.stringify(body).length;
    }
  } catch {
    res.status(400).json({ error: 'invalid-request', message: 'The body must be JSON.' });
    return undefined;
  }
  if (size > MAX_BODY_BYTES) {
    res.status(413).json({ error: 'too-large', message: 'The lab is too large to publish.' });
    return undefined;
  }
  return { body };
}

export interface CommunitySeams {
  store?: CommunityStore;
  now?: () => number;
}

/** /api/labs. A POST to a URL ending in /star is a star, so one function can serve both routes. */
export async function communityHttpHandler(req: HttpRequest, res: HttpResponse, env: CommunityEnv = process.env, seams: CommunitySeams = {}): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const store = seams.store ?? defaultStore(env);
  const path = (req.url ?? '').split('?')[0]!.replace(/\/+$/, '');
  if (req.method === 'GET') {
    send(res, await handleGet(readQuery(req) as ListQuery, env, store));
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'method-not-allowed', message: 'Use GET or POST.' });
    return;
  }
  if (path.endsWith('/star')) return communityStarHttpHandler(req, res, env, seams);
  const parsed = postBody(req, res, env);
  if (!parsed) return;
  send(res, await handlePublish(parsed.body, clientIp(req.headers, req.socket?.remoteAddress), env, store, seams.now));
}

/** /api/labs/star */
export async function communityStarHttpHandler(req: HttpRequest, res: HttpResponse, env: CommunityEnv = process.env, seams: CommunitySeams = {}): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'method-not-allowed', message: 'Use POST.' });
    return;
  }
  const parsed = postBody(req, res, env);
  if (!parsed) return;
  const store = seams.store ?? defaultStore(env);
  send(res, await handleStar(parsed.body, first(req.headers['x-device']), clientIp(req.headers, req.socket?.remoteAddress), env, store, seams.now));
}
