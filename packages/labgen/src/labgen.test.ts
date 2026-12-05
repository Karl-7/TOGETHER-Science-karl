import { describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { BACKDROPS, EXAMPLE_LABS, MATERIALS, PARTICLE_STYLES, SCENE_OBJECT_TYPES, type LabSpec } from '@together/labspec';
import {
  createLabgenState,
  createLabHttpHandler,
  handleCreateLab,
  labgenConfig,
  parsePartialJson,
  prepareCreateLab,
  LABGEN_SYSTEM_PROMPT,
  LABSPEC_OUTPUT_SCHEMA,
  type LabClient,
  type LabEvent,
  type LabStream,
} from './index';
import { toWire } from './prompt';
import { SCENE_OBJECTS, WIRE_ORDER } from './schema';
import { PLAN_OUTPUT_SCHEMA } from './plan/plan';
import { PLAN_SYSTEM_PROMPT } from './plan/prompt';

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

const ctx = (client: LabClient, extra: Record<string, unknown> = {}) => ({ client, state: createLabgenState(ENV), ip: '1.2.3.4', quality: null, ...extra });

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
    expect(c).toMatchObject({ available: true, model: 'claude-opus-5-5', effort: 'low', fast: true, search: false, searchMs: 1500, dailyCalls: 200, maxTokens: 8000, maxUsd: 5 });
    expect(labgenConfig({ ...ENV, LABGEN_MAX_TOKENS: '999999' }).maxTokens).toBe(16000);
    expect(labgenConfig({ ...ENV, LABGEN_FAST: '0' }).fast).toBe(false);
    expect(labgenConfig({ ...ENV, LABGEN_FAST: 'off' }).fast).toBe(false);
    expect(labgenConfig({ ...ENV, LABGEN_FAST: '1' }).fast).toBe(true);
    expect(labgenConfig({ ...ENV, LABGEN_SEARCH_MS: '0' }).searchMs).toBe(0);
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
    expect(p.speed).toBe('fast');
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

  it('repairs with a patch against the lab just written', async () => {
    const broken = JSON.stringify({ ...JSON.parse(labJson), readouts: [{ label: 'Length', expr: 'len', unit: 'm', digits: 2 }] });
    const fix = JSON.stringify({ ops: [{ op: 'replace', path: '/readouts/0/expr', value: 'L' }] });
    const { client, calls } = fakeClient([{ text: broken }, { text: fix }]);
    const result = await handleCreateLab({ prompt: 'pendulum' }, ENV, ctx(client));
    expect(result).toMatchObject({ status: 200, body: { spec: { readouts: [{ expr: 'L' }] } } });
    expect(calls).toHaveLength(2);
    expect((calls[1]!.output_config as { format?: unknown }).format).toBeUndefined();
    const msgs = calls[1]!.messages as { role: string; content: string }[];
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[2]!.content).toMatch(/readouts\[0\]\.expr: Unknown name "len"[\s\S]*Reply with a patch/);
  });

  it('gives up after a patch repair and a full repair', async () => {
    const { client, calls } = fakeClient([{ text: '{"title":"x"}' }, { text: 'not json' }, { text: 'not json' }]);
    const result = await handleCreateLab({ prompt: 'pendulum' }, ENV, ctx(client));
    expect(result).toMatchObject({ status: 422, body: { error: 'invalid-spec' } });
    expect(calls).toHaveLength(3);
    expect((calls[2]!.output_config as { format?: { type: string } }).format?.type).toBe('json_schema');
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

  it('keeps the board parts the model filled in and drops the ones written as ""', async () => {
    const wire = { ...toWire(lab), board: { lights: { level: 'input / 10', color: 'red' }, vessel: { level: '', color: '', label: '' }, tone: '', beepWhen: '', screen: { title: '', readout: -1 } } };
    const { client } = fakeClient([{ text: JSON.stringify(wire) }]);
    const r = await handleCreateLab({ prompt: 'pendulum length versus period' }, ENV, ctx(client));
    if (!('spec' in r.body)) throw new Error('no spec');
    expect(r.body.spec.board).toEqual({ lights: { level: 'input / 10', color: 'red' } });
    expect((LABSPEC_OUTPUT_SCHEMA.properties as Record<string, unknown>).board).toBeDefined();
  });

  it('keeps the sound effects the model wrote, without their "" parts', async () => {
    const sounds = [
      { effect: 'drip', level: '', when: 'input > 5', size: '' },
      { effect: 'pour', level: 'input / 10', when: '', size: '0.3' },
    ];
    const wire = { ...toWire(lab), board: { lights: { level: '', color: '' }, vessel: { level: '', color: '', label: '' }, tone: '', beepWhen: '', sounds, screen: { title: '', readout: -1 } } };
    const { client } = fakeClient([{ text: JSON.stringify(wire) }]);
    const r = await handleCreateLab({ prompt: 'pendulum length versus period' }, ENV, ctx(client));
    if (!('spec' in r.body)) throw new Error('no spec');
    expect(r.body.spec.board).toEqual({ sounds: [{ effect: 'drip', when: 'input > 5' }, { effect: 'pour', level: 'input / 10', size: '0.3' }] });
    const board = (LABSPEC_OUTPUT_SCHEMA.properties as Record<string, { properties: Record<string, { items: { properties: { effect: { enum: string[] } } } }> }>).board!;
    expect(board.properties.sounds!.items.properties.effect.enum).toContain('crackle');
  });

  it('keeps each request under the dollar cap', async () => {
    const tight = { ...ENV, LABGEN_MAX_USD: '0.2' };
    const { client, calls } = fakeClient([{ text: labJson }]);
    await handleCreateLab({ prompt: 'pendulum length versus period' }, tight, { ...ctx(client), state: createLabgenState(tight) });
    expect(calls[0]!.max_tokens as number).toBeLessThan(8000);
    const broke = { ...ENV, LABGEN_MAX_USD: '0.001' };
    const none = fakeClient([{ text: labJson }]);
    const r = await handleCreateLab({ prompt: 'pendulum length versus period' }, broke, { ...ctx(none.client), state: createLabgenState(broke) });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ error: 'over-budget' });
    expect(none.calls).toHaveLength(0);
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
    const sent = JSON.parse(init.body) as { include_domains: string[] };
    expect(sent).toMatchObject({ query: 'pendulum', search_depth: 'basic', max_results: 8 });
    expect(sent.include_domains).toContain('wikipedia.org');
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

describe('edits as patches', () => {
  const original: LabSpec = { ...lab, id: 'my-lab', facts: [{ text: 'Cited before.', source: 'https://example.org/old' }, ...lab.facts] };
  const patch = (ops: unknown[]) => JSON.stringify({ ops });
  const bobRed = { op: 'replace', path: '/scene/objects/4/color', value: 'red' };
  const massControl = { op: 'add', path: '/controls/-', value: { id: 'm', label: 'Mass', min: 0.1, max: 5, step: 0.1, value: 1, unit: 'kg' } };
  const run = async (replies: Reply[], env: Record<string, string> = ENV, refine: LabSpec = original) => {
    const { client, calls } = fakeClient(replies);
    const events: LabEvent[] = [];
    const job = prepareCreateLab({ prompt: 'make the bob red and add a mass slider', refine }, env, { client, state: createLabgenState(env), ip: '1.2.3.4' });
    if (!job.ok) throw new Error('refused');
    const result = await job.run((e) => events.push(e));
    return { result, events, calls };
  };

  it('applies a patch, keeps the id and existing sources, and asks without a schema', async () => {
    const { result, events, calls } = await run([{ text: patch([bobRed, massControl]) }]);
    expect(result.status).toBe(200);
    if (!('spec' in result.body)) throw new Error('no spec');
    expect(result.body.spec.id).toBe('my-lab');
    expect(result.body.spec.scene.objects[4]).toMatchObject({ type: 'body', color: 'red', label: 'Bob' });
    expect(result.body.spec.controls.map((c) => c.id)).toEqual(['amplitude', 'g', 'm']);
    expect(result.body.spec.facts[0]).toEqual({ text: 'Cited before.', source: 'https://example.org/old' });
    expect(result.body.spec.title).toBe(lab.title);
    expect(calls).toHaveLength(1);
    const p = calls[0]!;
    expect((p.output_config as { format?: unknown }).format).toBeUndefined();
    expect(p.max_tokens).toBe(4000);
    expect(p.speed).toBe('fast');
    const user = (p.messages as { content: string }[])[0]!.content;
    expect(user).toContain('scene.objects: 0 body rect slate; 1 line #3a4250');
    expect(user).toContain('4 body circle "Bob" copper');
    expect(user).toContain('Reply with the patch.');
    expect(events.filter((e) => e.type === 'partial').length).toBeGreaterThan(0);
  });

  it('streams the first operation before the reply is finished', async () => {
    const long = { op: 'replace', path: '/why', value: 'x '.repeat(400) + 'end.' };
    const { events } = await run([{ text: patch([bobRed, long]) }]);
    const partials = events.filter((e): e is Extract<LabEvent, { type: 'partial' }> => e.type === 'partial');
    expect(partials.length).toBeGreaterThanOrEqual(2);
    expect(partials[0]!.spec.scene.objects[4]).toMatchObject({ color: 'red' });
    expect(partials[0]!.spec.why).toBe(lab.why);
    expect(partials.at(-1)!.spec.why.endsWith('end.')).toBe(true);
  });

  it('never shows a half-applied state that does not validate', async () => {
    const rename = [
      { op: 'replace', path: '/variables/0/id', value: 'len' },
      { op: 'replace', path: '/variables/1/expr', value: '2 * pi * sqrt(len / g)' },
      { op: 'replace', path: '/variables/3/expr', value: 'len * 34' },
      { op: 'replace', path: '/readouts/0/expr', value: 'len' },
    ];
    const { result, events } = await run([{ text: patch(rename) }]);
    expect(result.status).toBe(200);
    const partials = events.filter((e): e is Extract<LabEvent, { type: 'partial' }> => e.type === 'partial');
    for (const p of partials) expect(p.spec.scene.objects).toHaveLength(lab.scene.objects.length);
  });

  it('falls back to a full rewrite when the patch does not apply', async () => {
    const edited = JSON.stringify({ ...JSON.parse(labJson), title: 'Rewritten pendulum' });
    const { result, events, calls } = await run([{ text: patch([{ op: 'replace', path: '/scene/objects/99/color', value: 'red' }]) }, { text: edited }]);
    expect(result).toMatchObject({ status: 200, body: { spec: { id: 'my-lab', title: 'Rewritten pendulum' } } });
    expect(calls).toHaveLength(2);
    expect((calls[1]!.output_config as { format?: { type: string } }).format?.type).toBe('json_schema');
    expect((calls[1]!.messages as { content: string }[])[0]!.content).toContain('not a patch');
    expect(events).toContainEqual({ type: 'status', text: 'Rewriting the lab' });
  });

  it('falls back when the patched lab does not validate, or the model asks to rewrite', async () => {
    const bad = await run([{ text: patch([{ op: 'replace', path: '/variables/1/expr', value: 'nope * 2' }]) }, { text: labJson }]);
    expect(bad.result.status).toBe(200);
    expect(bad.calls).toHaveLength(2);
    const rewrite = await run([{ text: '{"rewrite":true}' }, { text: labJson }]);
    expect(rewrite.result.status).toBe(200);
    expect(rewrite.calls).toHaveLength(2);
  });

  it('accepts a whole lab in edit mode', async () => {
    const edited = JSON.stringify({ ...JSON.parse(labJson), title: 'Whole lab instead' });
    const { result, calls } = await run([{ text: edited }]);
    expect(result).toMatchObject({ status: 200, body: { spec: { id: 'my-lab', title: 'Whole lab instead' } } });
    expect(calls).toHaveLength(1);
  });

  it('counts the fallback against the daily budget', async () => {
    const env = { ...ENV, LABGEN_DAILY_CALLS: '1' };
    const { result, calls } = await run([{ text: '{"rewrite":true}' }, { text: labJson }], env);
    expect(result).toMatchObject({ status: 503, body: { reason: 'daily-cap' } });
    expect(calls).toHaveLength(1);
  });

  it('retries at standard speed when fast mode is at capacity', async () => {
    const limited = new Anthropic.RateLimitError(429, { error: { message: 'fast mode limit' } }, 'fast mode limit', new Headers());
    const { result, calls } = await run([limited, { text: patch([bobRed]) }]);
    expect(result.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.speed).toBe('fast');
    expect(calls[1]!.speed).toBeUndefined();
  });

  it('does not retry a rate limit at standard speed when fast mode is off', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const limited = new Anthropic.RateLimitError(429, { error: { message: 'limit' } }, 'limit', new Headers());
    const { result, calls } = await run([limited], { ...ENV, LABGEN_FAST: '0' });
    errSpy.mockRestore();
    expect(result).toMatchObject({ status: 503, body: { reason: 'upstream-busy' } });
    expect(calls).toHaveLength(1);
  });
});

describe('output schema and prompt', () => {
  it('writes the scene before the variables, and covers every scene object type', () => {
    const props = Object.keys((LABSPEC_OUTPUT_SCHEMA as { properties: Record<string, unknown> }).properties);
    expect(props).toEqual([...WIRE_ORDER]);
    expect(props.indexOf('scene')).toBeLessThan(props.indexOf('variables'));
    expect(Object.keys(SCENE_OBJECTS).sort()).toEqual([...SCENE_OBJECT_TYPES].sort());
    for (const type of SCENE_OBJECT_TYPES) expect(LABGEN_SYSTEM_PROMPT).toContain(`- ${type}: { type, `);
  });

  it('asks for materials, a backdrop and particle styles, with "" leaving the choice to the engine', () => {
    const props = (LABSPEC_OUTPUT_SCHEMA as { properties: Record<string, { properties: Record<string, { enum?: string[]; items?: { anyOf: { properties: Record<string, { enum?: string[] }> }[] } }> }> }).properties;
    const scene = props.scene!.properties;
    expect(scene.backdrop!.enum).toEqual(['', ...BACKDROPS]);
    const byType = Object.fromEntries(scene.objects!.items!.anyOf.map((o) => [o.properties.type!.enum![0], o.properties]));
    expect(byType.body!.material!.enum).toEqual(['', ...MATERIALS]);
    expect(byType.line!.material!.enum).toEqual(['', ...MATERIALS]);
    expect(byType.particles!.style!.enum).toEqual(['', ...PARTICLE_STYLES]);
    expect(LABGEN_SYSTEM_PROMPT).toContain('material: metal, glass, wood');
    expect(LABGEN_SYSTEM_PROMPT).toContain('backdrop (bench, floor, grid, none or "")');
  });

  it('keeps the examples in writing order and valid', () => {
    expect(Object.keys(toWire(lab))).toEqual([...WIRE_ORDER]);
    expect(LABGEN_SYSTEM_PROMPT).toContain(labJson);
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

describe('plans', () => {
  const plan = {
    title: 'Tilt and roll',
    goal: 'Students tilt the board and watch a ball roll faster on a steeper slope.',
    board: '',
    parts: [
      { module: 'icm40608', purpose: 'Measures the tilt' },
      { module: 'st7735_tft', purpose: 'Shows the angle' },
    ],
  };
  const turn = { reply: 'We tilt the board and roll a ball. Shall the screen show the angle?', ...plan };
  const planJson = JSON.stringify(turn);

  it('writes a plan with one call, the planner prompt and its schema, and assigns ports in code', async () => {
    const { client, calls } = fakeClient([{ text: planJson }]);
    const job = prepareCreateLab({ prompt: 'a ball rolling down a slope', mode: 'plan' }, ENV, ctx(client));
    if (!job.ok) throw new Error('refused');
    const events: LabEvent[] = [];
    const result = await job.run((e) => events.push(e));
    expect(result.status).toBe(200);
    if (!('plan' in result.body)) throw new Error('no plan');
    expect(result.body.plan.title).toBe('Tilt and roll');
    expect(result.body.plan.board).toBeUndefined();
    expect(result.body).toMatchObject({ reply: turn.reply });
    expect(result.body.plan).not.toHaveProperty('reply');
    expect(result.body.ports).toMatchObject({ ok: true, board: '14port', placements: [{ part: 0, ports: [expect.any(String)] }, { part: 1, ports: [expect.any(String), expect.any(String)] }] });
    expect(events[0]).toEqual({ type: 'status', text: 'Thinking it through' });
    expect(calls).toHaveLength(1);
    const p = calls[0]!;
    expect(p.model).toBe('claude-opus-5-5');
    expect(p.output_config).toMatchObject({ effort: 'low', format: { type: 'json_schema', schema: PLAN_OUTPUT_SCHEMA } });
    expect(p.system).toEqual([{ type: 'text', text: PLAN_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }]);
    expect((p.messages as { content: string }[])[0]!.content).toContain('a ball rolling down a slope');
  });

  it('carries the conversation and the plan so far into the next turn', async () => {
    const revised = JSON.stringify({ ...turn, parts: [...plan.parts, { module: 'speaker', purpose: 'Beeps at 30 degrees' }] });
    const { client, calls } = fakeClient([{ text: revised }]);
    const history = [
      { role: 'teacher', text: 'a ball rolling down a slope' },
      { role: 'assistant', text: turn.reply },
    ];
    const result = await handleCreateLab({ prompt: 'add a beep at 30 degrees', mode: 'plan', plan, history }, ENV, ctx(client));
    expect(result).toMatchObject({ status: 200, body: { plan: { parts: [{}, {}, { module: 'speaker' }] } } });
    const msg = (calls[0]!.messages as { content: string }[])[0]!.content;
    expect(msg).toContain('Teacher: a ball rolling down a slope');
    expect(msg).toContain(`You: ${turn.reply}`);
    expect(msg).toContain('"title":"Tilt and roll"');
    expect(msg).toContain('add a beep at 30 degrees');
  });

  it('repairs an invalid plan once, then gives up with the checker messages', async () => {
    const broken = JSON.stringify({ ...turn, parts: [...plan.parts, { module: 'robot_arm', purpose: 'x' }] });
    let f = fakeClient([{ text: broken }, { text: planJson }]);
    expect(await handleCreateLab({ prompt: 'slope', mode: 'plan' }, ENV, ctx(f.client))).toMatchObject({ status: 200 });
    expect(f.calls).toHaveLength(2);
    expect((f.calls[1]!.messages as { content: string }[])[2]!.content).toMatch(/parts\.2\.module/);

    f = fakeClient([{ text: broken }, { text: broken }, { text: planJson }]);
    const r = await handleCreateLab({ prompt: 'slope', mode: 'plan' }, ENV, ctx(f.client));
    expect(r).toMatchObject({ status: 422, body: { error: 'invalid-plan', errors: [expect.stringMatching(/parts\.2\.module/)] } });
    expect(f.calls).toHaveLength(2);
  });

  it('counts each plan call against the daily budget and refuses without a key', async () => {
    const state = createLabgenState({ ...ENV, LABGEN_DAILY_CALLS: '1' });
    const { client, calls } = fakeClient([{ text: planJson }]);
    const env = { ...ENV, LABGEN_DAILY_CALLS: '1' };
    expect(await handleCreateLab({ prompt: 'slope', mode: 'plan' }, env, { client, state, ip: 'a' })).toMatchObject({ status: 200 });
    expect(await handleCreateLab({ prompt: 'slope', mode: 'plan' }, env, { client, state, ip: 'a' })).toMatchObject({ status: 503, body: { reason: 'daily-cap' } });
    expect(prepareCreateLab({ prompt: 'slope', mode: 'plan' }, {}, ctx(client))).toMatchObject({ ok: false, status: 503, body: { reason: 'no-key' } });
    expect(calls).toHaveLength(1);
  });

  it('rejects a bad mode, an invalid plan and a plan together with refine', () => {
    const { client } = fakeClient([]);
    expect(prepareCreateLab({ prompt: 'slope', mode: 'draw' }, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
    expect(prepareCreateLab({ prompt: 'slope', mode: 'plan', plan: { ...plan, parts: [{ module: 'robot_arm', purpose: 'x' }] } }, ENV, ctx(client))).toMatchObject({
      ok: false,
      status: 400,
      body: { errors: [expect.stringMatching(/parts\.0\.module/)] },
    });
    expect(prepareCreateLab({ prompt: 'slope', plan, refine: lab }, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
    expect(prepareCreateLab({ prompt: 'slope', mode: 'plan', history: [{ role: 'robot', text: 'hi' }] }, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
    expect(prepareCreateLab({ prompt: 'slope', history: [{ role: 'teacher', text: 'hi' }] }, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
    const long = Array.from({ length: 400 }, () => ({ role: 'teacher', text: 'x'.repeat(200) }));
    expect(prepareCreateLab({ prompt: 'slope', mode: 'plan', history: long }, ENV, ctx(client))).toMatchObject({ ok: false, status: 400 });
  });

  it('builds from the agreed plan: the brief is in the request and the input must match the planned sensor', async () => {
    // The example lab reads distance; the plan's sensor measures tilt, so the first lab fails the plan check.
    const fix = JSON.stringify({ ops: [{ op: 'replace', path: '/input/kind', value: 'tilt' }] });
    const { client, calls } = fakeClient([{ text: labJson }, { text: fix }]);
    const result = await handleCreateLab({ prompt: 'a ball rolling down a slope', plan }, ENV, ctx(client));
    expect(result).toMatchObject({ status: 200, body: { spec: { input: { kind: 'tilt' } } } });
    const msgs = calls[1]!.messages as { content: string }[];
    expect(msgs[0]!.content).toContain('The teacher agreed this plan');
    expect(msgs[0]!.content).toContain("The lab's input.kind must be tilt");
    expect(msgs[2]!.content).toMatch(/input\.kind: the agreed plan's sensors measure tilt, not distance/);
  });

  it('streams a plan as a done event', async () => {
    const out: string[] = [];
    const res = { status: () => res, setHeader() {}, json() {}, write: (c: string) => out.push(c), end() {} };
    await createLabHttpHandler({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { prompt: 'slope', mode: 'plan' } }, res, ENV, {
      client: fakeClient([{ text: planJson }]).client,
      state: createLabgenState(ENV),
    });
    const events = out.map((c) => JSON.parse(c));
    expect(events.at(-1)).toMatchObject({ type: 'done', plan: { title: 'Tilt and roll' }, ports: { ok: true } });
  });
});
