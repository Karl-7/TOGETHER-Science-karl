/**
 * Referee: abuse of POST /api/author and GET /api/health with the provider key blanked. No request in this
 * file can reach the network: global fetch is replaced by a trap, and every environment has an empty key
 * (or the kill switch on with a dummy key that must never be echoed).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { authorHttpHandler, healthHttpHandler, originAllowed, type HttpRequest, type HttpResponse } from '@together/authoring';

const NO_KEY = { ANTHROPIC_API_KEY: '', AUTHORING_ALLOWED_ORIGINS: '' };
const DUMMY = 'sk-referee-dummy-value-0000';
const OFF = { ANTHROPIC_API_KEY: DUMMY, AUTHORING_OFF: '1' };

let calls = 0;
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = vi.fn(async () => {
    calls++;
    throw new Error('network is not allowed in the referee suite');
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  expect(calls, 'no request may reach the network').toBe(0);
});

function capture() {
  const out: { status?: number; headers: Record<string, string>; body?: any } = { headers: {} };
  const res: HttpResponse = {
    status(code) { out.status = code; return res; },
    setHeader(name, value) { out.headers[name.toLowerCase()] = value; },
    json(value) { out.body = value; },
  };
  return { res, out };
}

const sameSite = { host: 'app.example', origin: 'https://app.example', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
const goodBody = { intent: 'Measure how the period of a pendulum depends on its length.' };

async function call(req: Partial<HttpRequest>, env: Record<string, string> = NO_KEY) {
  const { res, out } = capture();
  await authorHttpHandler({ method: 'POST', headers: sameSite, body: goodBody, ...req } as HttpRequest, res, env);
  return out;
}

describe('POST /api/author refuses abuse before configuration is consulted', () => {
  it('GET, PUT and OPTIONS are 405 with Allow: POST', async () => {
    for (const method of ['GET', 'PUT', 'OPTIONS', 'DELETE']) {
      const out = await call({ method });
      expect(out.status, method).toBe(405);
      expect(out.headers.allow).toBe('POST');
    }
  });

  it('simple-request content types (text/plain, form) are 415, closing the CSRF path', async () => {
    for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'application/json-patch+json', 'application/jsonx', '', 'text/json']) {
      const out = await call({ headers: { ...sameSite, 'content-type': ct } });
      expect(out.status, ct || '(none)').toBe(415);
    }
  });

  it('cross-site browser requests are 403', async () => {
    const cases = [
      { ...sameSite, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      { ...sameSite, origin: 'https://app.example.evil.example', 'sec-fetch-site': 'cross-site' },
      { ...sameSite, origin: 'null', 'sec-fetch-site': 'cross-site' },
      { ...sameSite, origin: 'https://app.example', 'sec-fetch-site': 'same-site' },
      { ...sameSite, origin: 'https://app.example', 'sec-fetch-site': 'cross-site' },
      { ...sameSite, origin: 'not a url', 'sec-fetch-site': 'same-origin' },
      { host: 'app.example', 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    ];
    for (const headers of cases) {
      const out = await call({ headers });
      expect(out.status, JSON.stringify(headers)).toBe(403);
    }
  });

  it('an allowlisted extra origin is accepted only exactly (no prefix or suffix match)', () => {
    const allow = ['https://partner.example'];
    expect(originAllowed({ origin: 'https://partner.example', host: 'app.example' }, allow)).toBe(true);
    expect(originAllowed({ origin: 'https://partner.example.evil.example', host: 'app.example' }, allow)).toBe(false);
    expect(originAllowed({ origin: 'http://partner.example', host: 'app.example' }, allow)).toBe(false);
    expect(originAllowed({ origin: 'https://evilpartner.example', host: 'app.example' }, allow)).toBe(false);
  });

  it('malformed, oversized and polluted bodies are 400, never 500, and never reach the provider', async () => {
    const bodies: unknown[] = [
      '{not json',
      'null',
      '[]',
      { intent: 'x'.repeat(5_000) },
      { intent: 'ok intent', extra: 1 },
      JSON.parse('{"intent":"Measure a pendulum period.","__proto__":{"polluted":true}}'),
      { intent: 'Measure a pendulum period.', locale: '../../etc' },
      { intent: 'Measure a pendulum period.', station: { channels: new Array(500).fill({}) } },
      { intent: 12 },
      'x'.repeat(2 * 1024 * 1024),
    ];
    for (const body of bodies) {
      const out = await call({ body });
      expect(out.status, typeof body === 'string' ? body.slice(0, 20) : JSON.stringify(body).slice(0, 60)).toBe(400);
    }
    expect(({} as any).polluted).toBeUndefined();
  });

  it('a valid request without a key is 503 authoring-unavailable (manual authoring stays possible)', async () => {
    const out = await call({});
    expect(out.status).toBe(503);
    expect(out.body).toMatchObject({ error: 'authoring-unavailable', reason: 'no-key' });
    expect(out.headers['cache-control']).toBe('no-store');
  });

  it('with the kill switch on, a configured key is never used and never echoed', async () => {
    const out = await call({}, OFF);
    expect(out.status).toBe(503);
    expect(out.body.reason).toBe('off');
    expect(JSON.stringify(out)).not.toContain(DUMMY);
  });
});

describe('GET /api/health', () => {
  it('reports availability without the key, the cap or spend details', () => {
    for (const env of [NO_KEY, OFF, { ANTHROPIC_API_KEY: DUMMY, AUTHORING_DAILY_CAP_USD: '0' }]) {
      const { res, out } = capture();
      healthHttpHandler({ method: 'GET', headers: {} }, res, env);
      expect(out.status).toBe(200);
      const text = JSON.stringify(out.body);
      expect(text).not.toContain(DUMMY);
      expect(text).not.toMatch(/sk-[A-Za-z0-9]/);
      expect(out.body.authoring).toBe('unavailable');
    }
  });
});
