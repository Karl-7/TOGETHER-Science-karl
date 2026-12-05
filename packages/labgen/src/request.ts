// Request helpers shared by the serverless handlers (lab assistant, community): the slice of the Node/Vercel
// request and response they use, the client IP for rate limits, the same-origin check, and on/off environment
// switches. No dependencies.

export type Headers = Record<string, string | string[] | undefined>;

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

/** An environment switch: 1, true, yes or on (any case) is on; anything else, or unset, is off. */
export const flag = (v: string | undefined) => ['1', 'true', 'yes', 'on'].includes((v ?? '').trim().toLowerCase());

export const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** Client IP for rate limiting: the platform header on Vercel, proxy headers elsewhere, the socket locally. */
export function clientIp(headers: Headers, socketAddress?: string): string {
  const hop = (v: string | string[] | undefined) => first(v)?.split(',')[0]?.trim() || undefined;
  return hop(headers['x-vercel-forwarded-for']) ?? hop(headers['x-forwarded-for']) ?? first(headers['x-real-ip']) ?? socketAddress ?? 'unknown';
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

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
