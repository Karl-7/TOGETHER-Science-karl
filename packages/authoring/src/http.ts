/**
 * HTTP handlers for POST /api/author and GET /api/health, written against the small slice of the Node/Vercel
 * request and response objects they use. The Vercel functions in api/ and the local dev server serve these.
 */
import { authoringStatus, handleAuthor, type AuthorEnv } from './handler';

type Headers = Record<string, string | string[] | undefined>;

export interface HttpRequest {
  method?: string;
  headers: Headers;
  body?: unknown;
  socket?: { remoteAddress?: string };
}

export interface HttpResponse {
  status(code: number): HttpResponse;
  setHeader(name: string, value: string): unknown;
  json(value: unknown): unknown;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/**
 * Client IP for rate limiting. On Vercel, `x-vercel-forwarded-for` is set by the platform edge and cannot be
 * supplied by the client, so it is preferred; `x-forwarded-for` (first hop) and `x-real-ip` cover other proxies,
 * and the socket address covers local development.
 */
export function clientIp(headers: Headers, socketAddress?: string): string {
  const hop = (v: string | string[] | undefined) => first(v)?.split(',')[0]?.trim() || undefined;
  return hop(headers['x-vercel-forwarded-for']) ?? hop(headers['x-forwarded-for']) ?? first(headers['x-real-ip']) ?? socketAddress ?? 'unknown';
}

/**
 * Same-origin check for browser requests. Browsers send `Sec-Fetch-Site` and `Origin`; a cross-site page must
 * not spend the authoring budget. Requests without either header (server-to-server, curl) are not browser
 * requests and pass; the per-IP limits and the spend cap still apply to them.
 */
export function originAllowed(headers: Headers, allowlist: string[]): boolean {
  const site = first(headers['sec-fetch-site']);
  const origin = first(headers.origin);
  const host = first(headers['x-forwarded-host']) ?? first(headers.host);
  if (origin && origin !== 'null') {
    try {
      const o = new URL(origin);
      if (allowlist.includes(o.origin)) return true;
      if (host && o.host === host) return site === undefined || site === 'same-origin';
    } catch {
      return false;
    }
    return false;
  }
  return site === undefined || site === 'same-origin';
}

const isJson = (contentType: string | undefined) => /^application\/json\s*(;|$)/i.test(contentType ?? '');

export function allowedOrigins(env: AuthorEnv): string[] {
  return (env.AUTHORING_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export async function authorHttpHandler(req: HttpRequest, res: HttpResponse, env: AuthorEnv = process.env): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'method-not-allowed', message: 'Use POST.' });
    return;
  }
  if (!isJson(first(req.headers['content-type']))) {
    res.status(415).json({ error: 'unsupported-media-type', message: 'Send the request as application/json.' });
    return;
  }
  if (!originAllowed(req.headers, allowedOrigins(env))) {
    res.status(403).json({ error: 'forbidden-origin', message: 'Requests must come from this site.' });
    return;
  }
  let body: unknown;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    res.status(400).json({ error: 'invalid-request', message: 'The body must be JSON.' });
    return;
  }
  const result = await handleAuthor(body, env, { ip: clientIp(req.headers, req.socket?.remoteAddress) });
  if (result.status === 429 && 'retryAfterS' in result.body && result.body.retryAfterS) {
    res.setHeader('Retry-After', String(result.body.retryAfterS));
  }
  res.status(result.status).json(result.body);
}

export function healthHttpHandler(_req: HttpRequest, res: HttpResponse, env: AuthorEnv = process.env): void {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ ok: true, ...authoringStatus(env) });
}
