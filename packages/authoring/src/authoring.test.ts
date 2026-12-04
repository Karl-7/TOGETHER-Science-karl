import { describe, expect, it, vi, afterEach } from 'vitest';
import { ExperimentManifest } from '@together/protocol';
import {
  AUTHOR_OUTPUT_SCHEMA,
  AUTHOR_SYSTEM_PROMPT,
  MAX_INTENT_CHARS,
  RateLimiter,
  SpendTracker,
  buildUserMessage,
  createAuthorState,
  fromWire,
  handleAuthor,
  schemaComplexity,
  toWireData,
  authorHttpHandler,
  authoringConfig,
  clientIp,
  originAllowed,
  type AuthorClient,
  type AuthorEnv,
} from './index';

const KEY = 'sk-ant-test-SECRET-1234567890';
const ENV: AuthorEnv = { ANTHROPIC_API_KEY: KEY };

/** A valid draft in wire form (maps as {key, value} lists, "" / [] for unset optionals). */
function wireDraft(overrides: Record<string, unknown> = {}) {
  return {
    schema: 'together.experiment/0.1',
    id: 'kinematics.ramp-angle-race',
    version: '0.1.0',
    title: 'Ramp angle race',
    summary: 'Compare how fast a toy car rolls down two ramp angles.',
    family: 'kinematics',
    learning: JSON.stringify({ question: 'Does a steeper ramp make the car faster?', objective: 'Measure and compare speeds.', mode: 'guided' }),
    apparatus: {
      objects: ['toy car', 'ramp', 'protractor'],
      requires: [{ id: 'range', accepts: ['tof.min_distance'], minRateHz: 5, why: 'Car position along the ramp.' }],
      setup: [{ id: 'mount', text: 'Place the sensor at the bottom of the ramp facing up.', check: '' }],
    },
    variables: [
      { id: 'distance', label: 'Distance', quantity: 'length', unit: 'mm', role: 'observed', source: { kind: 'channel', capability: 'tof.min_distance', instrument: '', node: '', model: '' }, description: '' },
      { id: 'angle', label: 'Ramp angle', quantity: 'angle', unit: 'deg', role: 'independent', source: { kind: 'manual', capability: '', instrument: 'protractor', resolution: 1, node: '', model: '' }, description: '' },
    ],
    acquisition: JSON.stringify({ trials: { conditions: [{ variable: 'angle', values: [10, 20], entered: 'manual' }], repeats: 3 }, durationS: 5, minRateHz: 5 }),
    analysis: [
      { id: 'smooth', op: 'moving_median', inputs: [{ key: 'signal', value: 'var:distance' }], params: [{ key: 'window', value: 3 }], label: '' },
      { id: 'speed', op: 'derivative', inputs: [{ key: 'signal', value: 'node:smooth' }], params: [], label: '' },
    ],
    models: '[]',
    visualization: JSON.stringify({ scene: 'linear-track' }),
    learner: JSON.stringify({ prompts: ['Which angle was faster?'] }),
    safety: JSON.stringify({ scope: 'Toy car on a table-top ramp.', supervision: 'teacher-present' }),
    ...overrides,
  };
}

function message(payload: unknown, extra: Record<string, unknown> = {}) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
    usage: { input_tokens: 1000, output_tokens: 2000, cache_read_input_tokens: 0, cache_creation_input_tokens: 4000 },
    ...extra,
  };
}

function mockClient(...responses: Array<unknown | Error>) {
  const create = vi.fn();
  for (const r of responses) {
    if (r instanceof Error) create.mockRejectedValueOnce(r);
    else create.mockResolvedValueOnce(r);
  }
  return { client: { beta: { messages: { create } } } as unknown as AuthorClient, create };
}

const good = () => message({ manifest: wireDraft(), rationale: 'Distance over time gives speed.', questions: ['Which two angles?'] });
const fresh = (env: AuthorEnv = ENV) => createAuthorState(env);
const INTENT = 'compare how fast a toy car rolls down two ramp angles using the distance sensor';

afterEach(() => vi.restoreAllMocks());

describe('output schema', () => {
  it('stays within grammar limits (24 optional, 16 union parameters)', () => {
    const c = schemaComplexity(AUTHOR_OUTPUT_SCHEMA);
    expect(c.optional).toBeLessThanOrEqual(24);
    expect(c.unions).toBeLessThanOrEqual(16);
  });

  it('every object is closed and lists all keys as properties', () => {
    const walk = (s: any): void => {
      if (s.type === 'object') expect(s.additionalProperties).toBe(false);
      Object.values(s.properties ?? {}).forEach(walk);
      (s.anyOf ?? []).forEach(walk);
      if (s.items) walk(s.items);
    };
    walk(AUTHOR_OUTPUT_SCHEMA);
  });

  it('round-trips maps and drops unset optionals', () => {
    const m = fromWire(wireDraft()) as any;
    expect(m.analysis[0].inputs).toEqual({ signal: 'var:distance' });
    expect(m.analysis[0].params).toEqual({ window: 3 });
    expect('label' in m.analysis[0]).toBe(false);
    expect(m.learning.mode).toBe('guided');
    expect(m.acquisition.trials.conditions[0].values).toEqual([10, 20]);
    expect(m.variables[0].source).toEqual({ kind: 'channel', capability: 'tof.min_distance' });
    expect(m.variables[1].source).toEqual({ kind: 'manual', instrument: 'protractor', resolution: 1 });
    expect((toWireData(m) as any).analysis[0].inputs).toEqual([{ key: 'signal', value: 'var:distance' }]);
  });

  it('system prompt names the vetted operators and the expression grammar', () => {
    expect(AUTHOR_SYSTEM_PROMPT).toContain('grid_to_points');
    expect(AUTHOR_SYSTEM_PROMPT).toContain('sqrt, sin, cos, tan, exp, log, abs');
    expect(AUTHOR_SYSTEM_PROMPT).toContain('"x": "t"');
    expect(AUTHOR_SYSTEM_PROMPT).not.toMatch(/use var:time/i);
    expect(AUTHOR_SYSTEM_PROMPT).toContain('Never invent channels');
  });
});

describe('input validation', () => {
  it('rejects bad input before checking configuration', async () => {
    const { client, create } = mockClient(good());
    for (const bad of [null, {}, { intent: '' }, { intent: 'x'.repeat(MAX_INTENT_CHARS + 1) }, { intent: INTENT, locale: 'not a tag!' }]) {
      const r = await handleAuthor(bad, {}, { client, state: fresh() });
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ error: 'invalid-request' });
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects unknown fields such as student run data', async () => {
    const r = await handleAuthor({ intent: INTENT, runs: [{ student: 'Ada' }] }, ENV, { state: fresh() });
    expect(r.status).toBe(400);
  });

  it('sends only the intent and the station profile', async () => {
    const { client, create } = mockClient(good());
    await handleAuthor({ intent: INTENT }, ENV, { client, state: fresh() });
    const params = create.mock.calls[0]![0];
    expect(params.messages).toHaveLength(1);
    expect(params.messages[0].content).toBe(buildUserMessage({ intent: INTENT }));
    expect(JSON.stringify(params)).not.toContain(KEY);
  });
});

describe('availability', () => {
  it('kill switch returns 503 authoring-unavailable without calling the model', async () => {
    const { client, create } = mockClient(good());
    const r = await handleAuthor({ intent: INTENT }, { ...ENV, AUTHORING_OFF: '1' }, { client, state: fresh() });
    expect(r).toMatchObject({ status: 503, body: { error: 'authoring-unavailable', reason: 'off' } });
    expect(create).not.toHaveBeenCalled();
  });

  it('missing key returns 503 authoring-unavailable', async () => {
    const r = await handleAuthor({ intent: INTENT }, {}, { state: fresh() });
    expect(r).toMatchObject({ status: 503, body: { error: 'authoring-unavailable', reason: 'no-key' } });
  });
});

describe('caps', () => {
  it('refuses once the daily cap cannot cover a worst-case call', async () => {
    const env = { ...ENV, AUTHORING_DAILY_CAP_USD: '0.5' };
    const state = fresh(env);
    const { client, create } = mockClient(good(), good(), good(), good(), good());
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await handleAuthor({ intent: INTENT }, env, { client, state, ip: `10.0.0.${i}` })).status);
    expect(statuses[0]).toBe(200);
    expect(statuses).toContain(503);
    const last = await handleAuthor({ intent: INTENT }, env, { client, state, ip: '10.0.1.1' });
    expect(last.body).toMatchObject({ error: 'authoring-unavailable', reason: 'daily-cap' });
    expect(state.spend.spentToday()).toBeLessThanOrEqual(0.5);
    expect(create.mock.calls.length).toBeLessThan(5);
  });

  it('a zero cap never calls the model', async () => {
    const { client, create } = mockClient(good());
    const env = { ...ENV, AUTHORING_DAILY_CAP_USD: '0' };
    const r = await handleAuthor({ intent: INTENT }, env, { client, state: fresh(env) });
    expect(r.status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  });

  it('rate-limits per IP', async () => {
    const env = { ...ENV, AUTHORING_RATE_PER_MIN: '2' };
    const state = fresh(env);
    const { client } = mockClient(good(), good(), good(), good());
    const a1 = await handleAuthor({ intent: INTENT }, env, { client, state, ip: '1.1.1.1' });
    const a2 = await handleAuthor({ intent: INTENT }, env, { client, state, ip: '1.1.1.1' });
    const a3 = await handleAuthor({ intent: INTENT }, env, { client, state, ip: '1.1.1.1' });
    const b1 = await handleAuthor({ intent: INTENT }, env, { client, state, ip: '2.2.2.2' });
    expect([a1.status, a2.status, a3.status, b1.status]).toEqual([200, 200, 429, 200]);
    expect(a3.body).toMatchObject({ error: 'rate-limited' });
  });

  it('rate limiter enforces the daily window and spend resets each UTC day', () => {
    let t = Date.UTC(2026, 11, 4, 10);
    const rl = new RateLimiter(100, 3, () => t);
    expect([rl.take('a'), rl.take('a'), rl.take('a')]).toEqual([0, 0, 0]);
    expect(rl.take('a')).toBeGreaterThan(0);
    const spend = new SpendTracker(() => t);
    spend.reserve(1, 3)!(2.5);
    expect(spend.reserve(1, 3)).toBeNull();
    t += 86_400_000;
    expect(spend.reserve(1, 3)).not.toBeNull();
  });

  it('bounds max_tokens', async () => {
    const { client, create } = mockClient(good());
    await handleAuthor({ intent: INTENT }, { ...ENV, AUTHORING_MAX_TOKENS: '999999' }, { client, state: fresh() });
    expect(create.mock.calls[0]![0].max_tokens).toBeLessThanOrEqual(16000);
  });
});

describe('model output', () => {
  it('returns a parsed manifest with server-owned fields filled', async () => {
    const { client, create } = mockClient(good());
    const r = await handleAuthor({ intent: INTENT }, ENV, { client, state: fresh() });
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    const body = r.body as any;
    expect(ExperimentManifest.safeParse(body.manifest).success).toBe(true);
    expect(body.manifest.provenance.createdWith).toBe('studio-ai-assisted');
    expect(body.manifest.status.validation).toBe('draft');
    expect(body.questions).toEqual(['Which two angles?']);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.usage.attempts).toBe(1);
    expect(body.usage.costUsd).toBeCloseTo((1000 * 4 + 2000 * 20 + 4000 * 5) / 1e6, 6);
    const params = create.mock.calls[0]![0];
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.output_config.format.type).toBe('json_schema');
    expect(params.system[0].cache_control).toEqual({ type: 'ephemeral' });
    // The compiler's independent check travels with the draft.
    expect(body.report.manifestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.report.resolvedChannels.range).toBe('tof.min_distance');
    expect(body.diagnostics).toEqual(expect.arrayContaining(body.report.diagnostics));
  });

  it('compiles against the station when one is sent and flags channels it lacks', async () => {
    const station = {
      stationId: 's1', label: 'Bench', boardId: 'b', firmware: { name: 'f', version: '1' }, transport: 'bridge-ws',
      modules: [{ moduleId: 'aht20', instance: 'env', ports: [1] }],
      channels: [{ id: 'env.temperature', label: 'Temperature', quantity: { kind: 'temperature', unit: 'degC' }, shape: 'scalar', evidence: 'documented' }],
      configurationHash: 'cfg',
    };
    const { client } = mockClient(good());
    const r = await handleAuthor({ intent: INTENT, station }, ENV, { client, state: fresh() });
    expect(r.status).toBe(200);
    const report = (r.body as any).report;
    expect(report.stationConfigurationHash).toBe('cfg');
    expect(report.readiness).not.toBe('ready');
  });

  it('retries once with the diagnostics when parsing fails, then succeeds', async () => {
    const bad = message({ manifest: wireDraft({ version: 'one' }), rationale: 'r', questions: [] });
    const { client, create } = mockClient(bad, good());
    const r = await handleAuthor({ intent: INTENT }, ENV, { client, state: fresh() });
    expect(r.status).toBe(200);
    expect(create).toHaveBeenCalledTimes(2);
    const retry = create.mock.calls[1]![0];
    expect(retry.messages).toHaveLength(3);
    expect(retry.messages[1].role).toBe('assistant');
    expect(retry.messages[2].content).toContain('/version');
    expect((r.body as any).usage.attempts).toBe(2);
  });

  it('uses the injected compiler parser and reports its diagnostics after a failed retry', async () => {
    const parse = vi.fn(() => ({ diagnostics: [{ severity: 'error' as const, code: 'UNOBSERVABLE_VARIABLE', path: '/variables/0', message: 'no source', remedies: [] }] }));
    const { client, create } = mockClient(good(), message('not json'));
    const r = await handleAuthor({ intent: INTENT }, ENV, { client, state: fresh(), parse });
    expect(create).toHaveBeenCalledTimes(2);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ error: 'manifest-invalid' });
    expect(JSON.stringify(r.body)).toContain('OUTPUT_NOT_JSON');
  });

  it('maps refusals and truncation to clear errors', async () => {
    const { client } = mockClient(message('', { stop_reason: 'refusal' }), message('{', { stop_reason: 'max_tokens' }));
    const state = fresh();
    expect((await handleAuthor({ intent: INTENT }, ENV, { client, state })).body).toMatchObject({ error: 'authoring-declined' });
    expect((await handleAuthor({ intent: INTENT }, ENV, { client, state })).body).toMatchObject({ error: 'authoring-incomplete' });
  });
});

describe('http handler', () => {
  const res = () => {
    const r: any = { code: 0, headers: {} as Record<string, string>, body: undefined };
    r.status = (c: number) => ((r.code = c), r);
    r.setHeader = (k: string, v: string) => ((r.headers[k] = v), r);
    r.json = (v: unknown) => ((r.body = v), r);
    return r;
  };

  it('requires JSON and a same-origin browser request', async () => {
    const r1 = res();
    await authorHttpHandler({ method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }, r1, { AUTHORING_OFF: '1' });
    expect(r1.code).toBe(415);
    const r2 = res();
    await authorHttpHandler(
      { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example', host: 'lab.example', 'sec-fetch-site': 'cross-site' }, body: { intent: INTENT } },
      r2,
      { AUTHORING_OFF: '1' },
    );
    expect(r2.code).toBe(403);
    const r3 = res();
    await authorHttpHandler(
      { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8', origin: 'https://lab.example', host: 'lab.example', 'sec-fetch-site': 'same-origin' }, body: { intent: INTENT } },
      r3,
      { AUTHORING_OFF: '1' },
    );
    expect(r3.code).toBe(503);
  });

  it('accepts allowlisted origins and prefers the platform client IP header', () => {
    const cross = { origin: 'https://studio.example', host: 'lab.example', 'sec-fetch-site': 'cross-site' };
    expect(originAllowed(cross, [])).toBe(false);
    expect(originAllowed(cross, ['https://studio.example'])).toBe(true);
    expect(originAllowed({}, [])).toBe(true);
    expect(clientIp({ 'x-vercel-forwarded-for': '9.9.9.9', 'x-forwarded-for': '1.1.1.1, 2.2.2.2' })).toBe('9.9.9.9');
    expect(clientIp({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2' })).toBe('1.1.1.1');
  });

  it('defaults the daily cap to 2 USD', () => {
    expect(authoringConfig({}).capUsd).toBe(2);
  });
});

describe('secrets', () => {
  it('never puts the key in returned errors or logs, and never throws', async () => {
    const logs: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')));
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')));
    const boom = new Error(`401 invalid x-api-key ${KEY}`);
    const { client } = mockClient(boom);
    const r = await handleAuthor({ intent: INTENT }, ENV, { client, state: fresh() });
    expect(r.status).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(logs.join('\n')).not.toContain(KEY);

    const throwingParse = () => {
      throw new Error(`parser saw ${KEY}`);
    };
    const { client: c2 } = mockClient(good());
    const r2 = await handleAuthor({ intent: INTENT }, ENV, { client: c2, state: fresh(), parse: throwingParse });
    expect(r2.status).toBe(500);
    expect(JSON.stringify(r2)).not.toContain(KEY);
    expect(logs.join('\n')).not.toContain(KEY);
  });
});
