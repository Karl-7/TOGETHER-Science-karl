import { describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { EXAMPLE_LABS, type LabSpec } from '@together/labspec';
import {
  createLabgenState,
  createLabHttpHandler,
  handleCreateLab,
  labgenConfig,
  parsePartialJson,
  prepareCreateLab,
  LABGEN_SYSTEM_PROMPT,
  type LabClient,
  type LabEvent,
  type LabStream,
} from './index';
import { toWire } from './prompt';

const ENV = { ANTHROPIC_API_KEY: 'sk-test-secret' };
const lab = EXAMPLE_LABS[0]!;
const labJson = JSON.stringify(toWire(lab));

type Reply = { text: string; stop?: string } | Error;

/** A fake SDK client that streams each reply in small chunks. */
function fakeClient(replies: Reply[]) {
  const calls: Record<string, unknown>[] = [];
  const client: LabClient = {
    beta: {
      messages: {
        stream(params) {
          calls.push(params as unknown as Record<string, unknown>);
          const reply = replies.shift() ?? new Error('no more replies');
          const listeners: ((d: string, s: string) => void)[] = [];
          const s: LabStream = {
            on(_e, l) {
              listeners.push(l);
              return s;
            },
            async finalMessage() {
              if (reply instanceof Error) throw reply;
              let snap = '';
              for (let i = 0; i < reply.text.length; i += 160) {
                const d = reply.text.slice(i, i + 160);
                snap += d;
                listeners.forEach((l) => l(d, snap));
                await new Promise((r) => setTimeout(r, 0));
              }
              return {
                id: 'msg',
                type: 'message',
                role: 'assistant',
                model: 'claude-opus-5-5',
                content: [{ type: 'text', text: reply.text, citations: null }],
                stop_reason: reply.stop ?? 'end_turn',
                stop_sequence: null,
                usage: { input_tokens: 1, output_tokens: 1 },
              } as unknown as Anthropic.Beta.Messages.BetaMessage;
            },
            abort() {},
          };
          return s;
        },
      },
    },
  };
  return { client, calls };
}

const ctx = (client: LabClient, extra: Record<string, unknown> = {}) => ({ client, state: createLabgenState(ENV), ip: '1.2.3.4', ...extra });

describe('parsePartialJson', () => {
  it('parses complete JSON', () => {
    expect(parsePartialJson('{"a":1,"b":[1,2]}')).toEqual({ value: { a: 1, b: [1, 2] }, complete: true, lastKey: 'b' });
  });
  it('closes open strings, arrays and objects', () => {
    expect(parsePartialJson('{"title":"Pendu')?.value).toEqual({ title: 'Pendu' });
    expect(parsePartialJson('{"a":[1,2,{"b":"x"')?.value).toEqual({ a: [1, 2, { b: 'x' }] });
  });
  it('drops keys and numbers that are not finished', () => {
    expect(parsePartialJson('{"a":1,"b":')?.value).toEqual({ a: 1 });
    expect(parsePartialJson('{"a":1,"b":12')?.value).toEqual({ a: 1 });
    expect(parsePartialJson('{"a":1,"bc')?.value).toEqual({ a: 1 });
    expect(parsePartialJson('{"a":"x\\')?.value).toEqual({ a: 'x' });
    expect(parsePartialJson('{"a":"x\\u00')?.value).toEqual({ a: 'x' });
  });
  it('reports the top-level key in progress and ignores fences', () => {
    const p = parsePartialJson('```json\n{"title":"A","scene":{"objects":[{"type":"bo');
    expect(p?.lastKey).toBe('scene');
    expect(p?.value).toEqual({ title: 'A', scene: { objects: [{ type: 'bo' }] } });
  });
  it('parses every prefix of a real spec without throwing', () => {
    for (let i = 0; i <= labJson.length; i += 7) parsePartialJson(labJson.slice(0, i));
    expect(parsePartialJson(labJson)?.value).toEqual(JSON.parse(labJson));
  });
});

describe('config and caps', () => {
  it('defaults', () => {
    const c = labgenConfig(ENV);
    expect(c).toMatchObject({ available: true, model: 'claude-opus-5-5', effort: 'low', fast: false, search: false, dailyCalls: 200, maxTokens: 8000 });
    expect(labgenConfig({ ...ENV, LABGEN_MAX_TOKENS: '999999' }).maxTokens).toBe(16000);
  });

  it('refuses without a key or when switched off, before any call', () => {
    const { client, calls } = fakeClient([]);
    expect(prepareCreateLab({ prompt: 'a pendulum' }, {}, ctx(client))).toMatchObject({ ok: false, status: 503, body: { error: 'unavailable', reason: 'no-key' } });
    expect(prepareCreateLab({ prompt: 'a pendulum' }, { ...ENV, LABGEN_OFF: '1' }, ctx(client))).toMatchObject({ ok: false, status: 503, body: { reason: 'off' } });
    expect(calls).toHaveLength(0);
  });

  it('validates the request', () => {
    const { client } = fakeClient([]);
    expect(prepareCreateLab({}, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
    expect(prepareCreateLab({ prompt: 'x'.repeat(1501) }, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
    expect(prepareCreateLab({ prompt: 'make it red', refine: 'nope' }, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
  });

  it('rate limits per IP and caps daily calls', () => {
    const env = { ...ENV, LABGEN_RATE_PER_MIN: '2' };
    const state = createLabgenState(env);
    const { client } = fakeClient([]);
    const c = { client, state, ip: '9.9.9.9' };
    expect(prepareCreateLab({ prompt: 'a pendulum' }, env, c).ok).toBe(true);
    expect(prepareCreateLab({ prompt: 'a pendulum' }, env, c).ok).toBe(true);
    expect(prepareCreateLab({ prompt: 'a pendulum' }, env, c)).toMatchObject({ ok: false, status: 429, body: { error: 'rate-limited' } });

    const capEnv = { ...ENV, LABGEN_DAILY_CALLS: '1' };
    const capState = createLabgenState(capEnv);
    expect(prepareCreateLab({ prompt: 'a pendulum' }, capEnv, { client, state: capState, ip: 'a' }).ok).toBe(true);
    expect(prepareCreateLab({ prompt: 'a pendulum' }, capEnv, { client, state: capState, ip: 'b' })).toMatchObject({ ok: false, body: { reason: 'daily-cap' } });
  });
});

describe('create and refine', () => {
  it('streams partials and returns a validated spec', async () => {
    const { client, calls } = fakeClient([{ text: labJson }]);
    const job = prepareCreateLab({ prompt: 'pendulum length versus period' }, ENV, ctx(client));
    if (!job.ok) throw new Error('refused');
    const events: LabEvent[] = [];
    vi.spyOn(Date, 'now').mockImplementation(() => events.length * 1000 + Math.random());
    const result = await job.run((e) => events.push(e));
    vi.restoreAllMocks();
    expect(result.status).toBe(200);
    if (!('spec' in result.body)) throw new Error('no spec');
    expect(result.body.spec.title).toBe(lab.title);
    expect(result.body.spec.id).toBe('pendulum-length-and-period');
    expect(events[0]).toEqual({ type: 'status', text: 'Designing the lab' });
    expect(events.some((e) => e.type === 'partial')).toBe(true);

    const p = calls[0]!;
    expect(p.model).toBe('claude-opus-5-5');
    expect(p.max_tokens).toBe(8000);
    expect(p.thinking).toBeUndefined();
    expect(p.speed).toBeUndefined();
    expect(p.output_config).toMatchObject({ effort: 'low', format: { type: 'json_schema' } });
    expect(p.system).toEqual([{ type: 'text', text: LABGEN_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }]);
  });

  it('repairs once when the first spec is invalid', async () => {
    const broken = JSON.stringify({ ...JSON.parse(labJson), variables: [{ id: 'L', label: '', expr: 'nope * 2', unit: '' }] });
    const { client, calls } = fakeClient([{ text: broken }, { text: labJson }]);
    const result = await handleCreateLab({ prompt: 'pendulum' }, ENV, ctx(client));
    expect(result.status).toBe(200);
    expect(calls).toHaveLength(2);
    const msgs = calls[1]!.messages as { role: string; content: string }[];
    expect(msgs).toHaveLength(3);
    expect(msgs[2]!.content).toMatch(/variables\[0\]\.expr: Unknown name "nope"/);
  });

  it('gives up after one repair', async () => {
    const { client, calls } = fakeClient([{ text: '{"title":"x"}' }, { text: 'not json' }]);
    const result = await handleCreateLab({ prompt: 'pendulum' }, ENV, ctx(client));
    expect(result).toMatchObject({ status: 422, body: { error: 'invalid-spec' } });
    expect(calls).toHaveLength(2);
  });

  it('edits an existing lab and keeps its id', async () => {
    const edited = JSON.stringify({ ...JSON.parse(labJson), title: 'Heavier pendulum' });
    const { client, calls } = fakeClient([{ text: edited }]);
    const original: LabSpec = { ...lab, id: 'my-lab' };
    const events: LabEvent[] = [];
    const job = prepareCreateLab({ prompt: 'make it heavier', refine: original }, ENV, ctx(client));
    if (!job.ok) throw new Error('refused');
    const result = await job.run((e) => events.push(e));
    expect(result.status).toBe(200);
    if (!('spec' in result.body)) throw new Error('no spec');
    expect(result.body.spec).toMatchObject({ id: 'my-lab', title: 'Heavier pendulum' });
    expect(events[0]).toEqual({ type: 'status', text: 'Updating the lab' });
    const user = (calls[0]!.messages as { content: string }[])[0]!.content;
    expect(user).toContain('make it heavier');
    expect(user).toContain(lab.title);
  });

  it('handles refusals and upstream errors cleanly', async () => {
    const refused = await handleCreateLab({ prompt: 'pendulum' }, ENV, ctx(fakeClient([{ text: '', stop: 'refusal' }]).client));
    expect(refused).toMatchObject({ status: 422, body: { error: 'declined' } });

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const authErr = new Anthropic.AuthenticationError(401, { error: { message: 'bad key sk-test-secret' } }, 'bad key sk-test-secret', new Headers());
    const auth = await handleCreateLab({ prompt: 'pendulum' }, ENV, ctx(fakeClient([authErr]).client));
    expect(auth).toMatchObject({ status: 503, body: { error: 'unavailable', reason: 'upstream-auth' } });
    for (const call of errSpy.mock.calls) expect(String(call[0])).not.toContain('sk-test-secret');
    errSpy.mockRestore();
  });

  it('retries without the output schema when the API rejects the request', async () => {
    const bad = new Anthropic.BadRequestError(400, { error: { message: 'schema' } }, 'schema', new Headers());
    const { client, calls } = fakeClient([bad, { text: labJson }]);
    const result = await handleCreateLab({ prompt: 'pendulum' }, ENV, ctx(client));
    expect(result.status).toBe(200);
    expect((calls[1]!.output_config as { format?: unknown }).format).toBeUndefined();
  });

  it('uses fast mode and a custom model when configured', async () => {
    const { client, calls } = fakeClient([{ text: labJson }]);
    await handleCreateLab({ prompt: 'pendulum' }, { ...ENV, LABGEN_FAST: '1', LABGEN_MODEL: 'claude-sonnet-5-5', LABGEN_EFFORT: 'medium' }, ctx(client));
    expect(calls[0]).toMatchObject({ speed: 'fast', model: 'claude-sonnet-5-5', output_config: { effort: 'medium' } });
  });

  it('grounds new labs with a time-boxed search and keeps only cited sources', async () => {
    const withFact = JSON.stringify({
      ...JSON.parse(labJson),
      facts: [
        { text: 'Cited.', source: 'https://example.org/pendulum' },
        { text: 'Invented.', source: 'https://made-up.example/x' },
      ],
    });
    const { client, calls } = fakeClient([{ text: withFact }]);
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: async () => ({ results: [{ title: 'Pendulum', url: 'https://example.org/pendulum', content: 'T = 2 pi sqrt(L/g)' }, { url: 'javascript:alert(1)' }] }),
    }));
    const events: LabEvent[] = [];
    const job = prepareCreateLab({ prompt: 'pendulum' }, { ...ENV, TAVILY_API_KEY: 'tvly-secret' }, ctx(client, { fetch: fetchFn }));
    if (!job.ok) throw new Error('refused');
    const result = await job.run((e) => events.push(e));
    expect(events[0]).toEqual({ type: 'status', text: 'Searching sources' });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe('https://api.tavily.com/search');
    expect(init.headers.Authorization).toBe('Bearer tvly-secret');
    expect(JSON.parse(init.body)).toMatchObject({ search_depth: 'basic', max_results: 5 });
    expect((calls[0]!.messages as { content: string }[])[0]!.content).toContain('https://example.org/pendulum');
    if (!('spec' in result.body)) throw new Error('no spec');
    expect(result.body.sources).toEqual([{ title: 'Pendulum', url: 'https://example.org/pendulum' }]);
    expect(result.body.spec.facts).toEqual([{ text: 'Cited.', source: 'https://example.org/pendulum' }, { text: 'Invented.' }]);
  });

  it('carries on without sources when the search fails', async () => {
    const { client } = fakeClient([{ text: labJson }]);
    const fetchFn = vi.fn(async () => {
      throw new Error('network down');
    });
    const result = await handleCreateLab({ prompt: 'pendulum' }, { ...ENV, TAVILY_API_KEY: 'k' }, ctx(client, { fetch: fetchFn }));
    expect(result).toMatchObject({ status: 200, body: { sources: [] } });
  });
});

describe('createLabHttpHandler', () => {
  function fakeRes() {
    const out = { status: 0, headers: {} as Record<string, string>, json: undefined as unknown, chunks: [] as string[], ended: false };
    const res = {
      status(c: number) {
        out.status = c;
        return res;
      },
      setHeader(n: string, v: string) {
        out.headers[n.toLowerCase()] = v;
      },
      json(v: unknown) {
        out.json = v;
      },
      write(c: string) {
        out.chunks.push(c);
      },
      end() {
        out.ended = true;
      },
    };
    return { res, out };
  }
  const post = (body: unknown, extra: Record<string, unknown> = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body, ...extra });

  it('answers GET with availability and never the key', async () => {
    const { res, out } = fakeRes();
    await createLabHttpHandler({ method: 'GET', headers: {} }, res, ENV);
    expect(out.json).toMatchObject({ available: true, model: 'claude-opus-5-5' });
    expect(JSON.stringify(out.json)).not.toContain('sk-test');
  });

  it('returns 503 JSON without a key, and rejects cross-site and non-JSON requests', async () => {
    let r = fakeRes();
    await createLabHttpHandler(post({ prompt: 'pendulum' }), r.res, {});
    expect(r.out.status).toBe(503);
    expect(r.out.json).toMatchObject({ error: 'unavailable' });
    r = fakeRes();
    await createLabHttpHandler(post({ prompt: 'pendulum' }, { headers: { 'content-type': 'application/json', origin: 'https://evil.example', host: 'site.example' } }), r.res, ENV);
    expect(r.out.status).toBe(403);
    r = fakeRes();
    await createLabHttpHandler({ method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' }, r.res, ENV);
    expect(r.out.status).toBe(415);
    r = fakeRes();
    await createLabHttpHandler({ method: 'PUT', headers: {} }, r.res, ENV);
    expect(r.out.status).toBe(405);
  });

  it('streams NDJSON events ending in done, or JSON with ?stream=0', async () => {
    let r = fakeRes();
    await createLabHttpHandler(post({ prompt: 'pendulum' }), r.res, ENV, { client: fakeClient([{ text: labJson }]).client, state: createLabgenState(ENV) });
    expect(r.out.status).toBe(200);
    expect(r.out.headers['content-type']).toMatch(/application\/x-ndjson/);
    const events = r.out.chunks.map((c) => JSON.parse(c));
    expect(events[0]).toEqual({ type: 'status', text: 'Designing the lab' });
    expect(events.at(-1)).toMatchObject({ type: 'done', spec: { title: lab.title }, sources: [] });
    expect(r.out.ended).toBe(true);

    r = fakeRes();
    await createLabHttpHandler(post({ prompt: 'pendulum' }, { url: '/api/create-lab?stream=0' }), r.res, ENV, { client: fakeClient([{ text: labJson }]).client, state: createLabgenState(ENV) });
    expect(r.out.status).toBe(200);
    expect(r.out.json).toMatchObject({ spec: { title: lab.title }, sources: [] });
    expect(r.out.chunks).toHaveLength(0);
  });

  it('reports failures after the stream started as an error event', async () => {
    const r = fakeRes();
    await createLabHttpHandler(post({ prompt: 'pendulum' }), r.res, ENV, { client: fakeClient([{ text: '', stop: 'refusal' }]).client, state: createLabgenState(ENV) });
    const events = r.out.chunks.map((c) => JSON.parse(c));
    expect(events.at(-1)).toMatchObject({ type: 'error', error: 'declined' });
  });
});
