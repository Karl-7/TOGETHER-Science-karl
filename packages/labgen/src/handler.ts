/**
 * Lab creation and editing, transport-agnostic. `prepareCreateLab` runs every check that needs no network
 * (request shape, kill switch, key, per-IP rate, daily call budget) and either refuses or returns a job; the
 * job streams progress through `emit` and resolves to {status, body}. It never throws and never logs the key.
 */
import Anthropic from '@anthropic-ai/sdk';
import { sanitizePartialLabSpec, validateLabSpec, type LabSpec } from '@together/labspec';
import { parsePartialJson } from './partial';
import { LABGEN_SYSTEM_PROMPT, buildCreateMessage, buildRefineMessage, buildRepairMessage, type SearchSnippet } from './prompt';
import { LABSPEC_OUTPUT_SCHEMA } from './schema';
import { DailyCounter, RateLimiter } from './limits';
import { searchSources, type FetchFn } from './search';

export const MAX_PROMPT_CHARS = 1500;
const MAX_REFINE_JSON_CHARS = 60_000;
export const DEFAULT_MODEL = 'claude-opus-5-5';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
type Effort = (typeof EFFORTS)[number];

/** Environment variables read here. Anything else in the environment is ignored. */
export interface LabgenEnv {
  ANTHROPIC_API_KEY?: string;
  TAVILY_API_KEY?: string;
  LABGEN_OFF?: string;
  LABGEN_MODEL?: string;
  LABGEN_EFFORT?: string;
  LABGEN_FAST?: string;
  LABGEN_DAILY_CALLS?: string;
  LABGEN_RATE_PER_MIN?: string;
  LABGEN_RATE_PER_DAY?: string;
  LABGEN_MAX_TOKENS?: string;
  LABGEN_TIMEOUT_S?: string;
  LABGEN_ALLOWED_ORIGINS?: string;
  [key: string]: string | undefined;
}

const num = (v: string | undefined, fallback: number) => {
  const n = v === undefined || v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const flag = (v: string | undefined) => ['1', 'true', 'yes', 'on'].includes((v ?? '').trim().toLowerCase());

export interface LabgenConfig {
  available: boolean;
  reason?: 'off' | 'no-key';
  model: string;
  effort: Effort;
  fast: boolean;
  search: boolean;
  dailyCalls: number;
  perMinute: number;
  perDay: number;
  maxTokens: number;
  timeoutMs: number;
}

export function labgenConfig(env: LabgenEnv): LabgenConfig {
  const off = flag(env.LABGEN_OFF);
  const key = (env.ANTHROPIC_API_KEY ?? '').trim();
  const effort = (env.LABGEN_EFFORT ?? '').trim().toLowerCase() as Effort;
  return {
    available: !off && key !== '',
    reason: off ? 'off' : key === '' ? 'no-key' : undefined,
    model: (env.LABGEN_MODEL ?? '').trim() || DEFAULT_MODEL,
    effort: EFFORTS.includes(effort) ? effort : 'low',
    fast: flag(env.LABGEN_FAST),
    search: (env.TAVILY_API_KEY ?? '').trim() !== '',
    dailyCalls: Math.max(0, Math.round(num(env.LABGEN_DAILY_CALLS, 200))),
    perMinute: Math.max(1, Math.round(num(env.LABGEN_RATE_PER_MIN, 10))),
    perDay: Math.max(1, Math.round(num(env.LABGEN_RATE_PER_DAY, 100))),
    maxTokens: Math.round(clamp(num(env.LABGEN_MAX_TOKENS, 8000), 1000, 16_000)),
    timeoutMs: Math.round(clamp(num(env.LABGEN_TIMEOUT_S, 150), 10, 170) * 1000),
  };
}

// ---------------------------------------------------------------------------------------------
// State and client seams (injected in tests).
// ---------------------------------------------------------------------------------------------

export interface LabgenState {
  limiter: RateLimiter;
  calls: DailyCounter;
}

export function createLabgenState(env: LabgenEnv, now: () => number = Date.now): LabgenState {
  const cfg = labgenConfig(env);
  return { limiter: new RateLimiter(cfg.perMinute, cfg.perDay, now), calls: new DailyCounter(now) };
}

let sharedState: LabgenState | undefined;
const defaultState = (env: LabgenEnv) => (sharedState ??= createLabgenState(env));

export function labgenStatus(env: LabgenEnv, state: LabgenState = defaultState(env)) {
  const cfg = labgenConfig(env);
  const capped = state.calls.usedToday() >= cfg.dailyCalls;
  return {
    available: cfg.available && !capped,
    reason: cfg.reason ?? (capped ? 'daily-cap' : undefined),
    model: cfg.model,
    search: cfg.search,
  };
}

type StreamParams = Anthropic.Beta.Messages.MessageCreateParamsStreaming;
type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;

/** The slice of a streamed response the handler uses. */
export interface LabStream {
  on(event: 'text', listener: (delta: string, snapshot: string) => void): unknown;
  finalMessage(): Promise<BetaMessage>;
  abort(): void;
}

/** The slice of the SDK client the handler uses. */
export interface LabClient {
  beta: { messages: { stream(params: Omit<StreamParams, 'stream'>, options?: { signal?: AbortSignal }): LabStream } };
}

export interface LabContext {
  ip?: string;
  client?: LabClient;
  state?: LabgenState;
  fetch?: FetchFn;
  /** Aborts the job, for example when the browser disconnects. */
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------------------------
// Results and events
// ---------------------------------------------------------------------------------------------

export interface LabSource {
  title: string;
  url: string;
}

export type LabEvent = { type: 'status'; text: string } | { type: 'partial'; spec: LabSpec };

export type LabErrorCode = 'invalid-request' | 'unavailable' | 'rate-limited' | 'declined' | 'incomplete' | 'invalid-spec' | 'timeout' | 'upstream-error';

export interface LabErrorBody {
  error: LabErrorCode;
  message: string;
  reason?: string;
  retryAfterS?: number;
  errors?: string[];
}

export interface LabSuccessBody {
  spec: LabSpec;
  sources: LabSource[];
}

export type LabResult = { status: 200; body: LabSuccessBody } | { status: number; body: LabErrorBody };

export type PreparedJob =
  | { ok: false; status: number; body: LabErrorBody }
  | { ok: true; run(emit?: (ev: LabEvent) => void): Promise<LabResult> };

const refuse = (status: number, body: LabErrorBody) => ({ ok: false as const, status, body });
const fail = (status: number, body: LabErrorBody): LabResult => ({ status, body });

const UNAVAILABLE: Record<string, string> = {
  off: 'The lab assistant is switched off.',
  'no-key': 'The lab assistant is not configured.',
  'daily-cap': "Today's lab assistant budget is used up. Try again tomorrow.",
  'upstream-auth': 'The lab assistant is not configured correctly.',
  'upstream-busy': 'The lab assistant is busy. Try again in a moment.',
};
const unavailable = (reason: string): LabErrorBody => ({ error: 'unavailable', reason, message: UNAVAILABLE[reason] ?? UNAVAILABLE['no-key']! });

function redact(text: string, secrets: string[]): string {
  return secrets.reduce((t, s) => (s ? t.split(s).join('[redacted]') : t), text);
}

interface LabRequest {
  prompt: string;
  refine?: LabSpec;
}

function parseRequest(body: unknown): LabRequest | LabErrorBody {
  const bad = (message: string): LabErrorBody => ({ error: 'invalid-request', message });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('The body must be a JSON object.');
  const b = body as Record<string, unknown>;
  if (typeof b.prompt !== 'string') return bad('Describe the lab in "prompt".');
  const prompt = b.prompt.replace(/\s+/g, ' ').trim();
  if (prompt.length < 3) return bad('Describe the lab in a few words.');
  if (prompt.length > MAX_PROMPT_CHARS) return bad(`Keep the request under ${MAX_PROMPT_CHARS} characters.`);
  if (b.refine === undefined || b.refine === null) return { prompt };
  let size = 0;
  try {
    size = JSON.stringify(b.refine).length;
  } catch {
    return bad('The lab to edit is not valid JSON.');
  }
  if (size > MAX_REFINE_JSON_CHARS) return bad('The lab to edit is too large.');
  const checked = validateLabSpec(b.refine);
  const spec = checked.ok ? checked.spec : sanitizePartialLabSpec(b.refine);
  if (!spec) return bad('The lab to edit must be a LabSpec object.');
  return { prompt, refine: spec };
}

function readText(msg: BetaMessage): string {
  return msg.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

/** Parse the model's JSON, tolerating a code fence or stray text around the object. */
function parseOutput(text: string): unknown {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) return undefined;
  try {
    return JSON.parse(text.slice(s, e + 1));
  } catch {
    return parsePartialJson(text)?.value;
  }
}

/** The server owns id and version: a new lab gets a slug of its title, an edited lab keeps its id. */
function finish(raw: unknown, refine: LabSpec | undefined): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const o: Record<string, unknown> = { ...(raw as Record<string, unknown>), version: 1 };
  if (refine) o.id = refine.id;
  else delete o.id;
  return o;
}

function upstreamFailure(err: unknown, secrets: string[], aborted: boolean): LabResult {
  if (aborted || err instanceof Anthropic.APIUserAbortError) {
    return fail(504, { error: 'timeout', message: 'The lab took too long to write. Try a simpler request.' });
  }
  const status = err instanceof Anthropic.APIError ? err.status : undefined;
  // Log only the class and status: messages can echo request details.
  console.error(redact(`labgen: upstream call failed (${err instanceof Error ? err.name : 'unknown'}${status ? ` ${status}` : ''})`, secrets));
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return fail(503, unavailable('upstream-auth'));
  if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.APIConnectionTimeoutError || (typeof status === 'number' && status >= 500)) {
    return fail(503, unavailable('upstream-busy'));
  }
  return fail(502, { error: 'upstream-error', message: 'The lab could not be written. Try again.' });
}

export function prepareCreateLab(body: unknown, env: LabgenEnv, ctx: LabContext = {}): PreparedJob {
  // 1. Request shape first, before configuration.
  const req = parseRequest(body);
  if ('error' in req) return refuse(400, req);

  // 2. Kill switch and key.
  const cfg = labgenConfig(env);
  if (!cfg.available) return refuse(503, unavailable(cfg.reason ?? 'no-key'));

  // 3. Per-IP rate limit, then the global daily budget.
  const state = ctx.state ?? defaultState(env);
  const retryAfterS = state.limiter.take(ctx.ip ?? 'unknown');
  if (retryAfterS > 0) return refuse(429, { error: 'rate-limited', retryAfterS, message: `Too many requests. Try again in ${retryAfterS} s.` });
  if (!state.calls.take(cfg.dailyCalls)) return refuse(503, unavailable('daily-cap'));

  return { ok: true, run: (emit) => runJob(req, cfg, env, state, ctx, emit ?? (() => {})) };
}

async function runJob(req: LabRequest, cfg: LabgenConfig, env: LabgenEnv, state: LabgenState, ctx: LabContext, emit: (ev: LabEvent) => void): Promise<LabResult> {
  const key = (env.ANTHROPIC_API_KEY ?? '').trim();
  const searchKey = (env.TAVILY_API_KEY ?? '').trim();
  const secrets = [key, searchKey];
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), cfg.timeoutMs);
  const onAbort = () => deadline.abort();
  ctx.signal?.addEventListener('abort', onAbort);
  const safeEmit = (ev: LabEvent) => {
    try {
      emit(ev);
    } catch {
      /* a closed connection must not break the job */
    }
  };

  try {
    // 4. Optional grounding search, time-boxed, new labs only.
    let snippets: SearchSnippet[] = [];
    if (!req.refine && cfg.search) {
      safeEmit({ type: 'status', text: 'Searching sources' });
      const fetchFn = ctx.fetch ?? (globalThis.fetch as unknown as FetchFn);
      snippets = await searchSources(req.prompt, searchKey, fetchFn);
    }
    const sources: LabSource[] = snippets.map((s) => ({ title: s.title, url: s.url }));
    safeEmit({ type: 'status', text: req.refine ? 'Updating the lab' : 'Designing the lab' });

    const client: LabClient = ctx.client ?? (new Anthropic({ apiKey: key, maxRetries: 1 }) as unknown as LabClient);
    const messages: MessageParam[] = [
      { role: 'user', content: req.refine ? buildRefineMessage(req.prompt, req.refine) : buildCreateMessage(req.prompt, snippets) },
    ];
    let useFormat = true;
    let repaired = false;
    let lastErrors: string[] = [];

    for (let call = 1; call <= 3; call++) {
      // The first call was counted by prepareCreateLab; a retry or repair counts again.
      if (call > 1 && !state.calls.take(cfg.dailyCalls)) break;
      const params: Omit<StreamParams, 'stream'> = {
        model: cfg.model,
        max_tokens: cfg.maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: [{ type: 'text', text: LABGEN_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        messages,
        output_config: useFormat ? { effort: cfg.effort, format: { type: 'json_schema', schema: LABSPEC_OUTPUT_SCHEMA } } : { effort: cfg.effort },
        ...(cfg.fast ? { speed: 'fast' as const } : {}),
      };

      let msg: BetaMessage;
      let lastPartialAt = 0;
      let lastPartialJson = '';
      const sendPartial = (snapshot: string) => {
        const parsed = parsePartialJson(snapshot);
        if (!parsed || !parsed.value || typeof parsed.value !== 'object') return;
        let value = parsed.value as Record<string, unknown>;
        if (req.refine) {
          // While editing, show the current lab with each section replaced once the model has finished it.
          const done = { ...value };
          if (!parsed.complete && parsed.lastKey) delete done[parsed.lastKey];
          value = { ...(req.refine as unknown as Record<string, unknown>), ...done };
        }
        const spec = sanitizePartialLabSpec(finish(value, req.refine));
        if (!spec || (!spec.title && spec.scene.objects.length === 0)) return;
        const json = JSON.stringify(spec);
        if (json === lastPartialJson) return;
        lastPartialJson = json;
        safeEmit({ type: 'partial', spec });
      };
      try {
        const stream = client.beta.messages.stream(params, { signal: deadline.signal });
        stream.on('text', (_delta, snapshot) => {
          const now = Date.now();
          if (now - lastPartialAt < 150) return;
          lastPartialAt = now;
          sendPartial(snapshot);
        });
        msg = await stream.finalMessage();
      } catch (err) {
        // A schema the API will not accept must not take the assistant down: retry once without it.
        if (useFormat && err instanceof Anthropic.BadRequestError && !deadline.signal.aborted) {
          useFormat = false;
          continue;
        }
        return upstreamFailure(err, secrets, deadline.signal.aborted);
      }

      if (msg.stop_reason === 'refusal') {
        return fail(422, { error: 'declined', message: 'This request cannot be turned into a lab. Try describing a science topic.' });
      }
      const text = readText(msg);
      let raw = parseOutput(text);
      if (msg.stop_reason === 'max_tokens') raw = parsePartialJson(text)?.value;
      const checked = validateLabSpec(finish(raw, req.refine));
      if (checked.ok) {
        // Facts may only cite URLs the search returned.
        const allowed = new Set(sources.map((s) => s.url));
        const spec: LabSpec = { ...checked.spec, facts: checked.spec.facts.map((f) => (f.source && !allowed.has(f.source) ? { text: f.text } : f)) };
        return { status: 200, body: { spec, sources } };
      }
      if (msg.stop_reason === 'max_tokens') {
        return fail(502, { error: 'incomplete', message: 'The lab was too large to finish. Try a simpler request.' });
      }
      lastErrors = raw === undefined ? ['spec: the reply was not a JSON object'] : checked.errors;
      if (repaired) break;
      repaired = true;
      // 5. One repair round, showing the model what failed.
      safeEmit({ type: 'status', text: 'Checking the details' });
      messages.push({ role: 'assistant', content: text || '{}' });
      messages.push({ role: 'user', content: buildRepairMessage(lastErrors.slice(0, 20)) });
    }

    return fail(422, { error: 'invalid-spec', message: 'The lab did not pass the checks. Try rephrasing the request.', errors: lastErrors.slice(0, 20) });
  } catch (err) {
    console.error(redact(`labgen: internal error (${err instanceof Error ? err.name : 'unknown'})`, secrets));
    return fail(500, { error: 'upstream-error', message: 'The lab could not be written. Try again.' });
  } finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener('abort', onAbort);
  }
}

/** Run a request to completion without streaming. */
export async function handleCreateLab(body: unknown, env: LabgenEnv, ctx: LabContext = {}): Promise<LabResult> {
  const job = prepareCreateLab(body, env, ctx);
  if (!job.ok) return { status: job.status, body: job.body };
  return job.run();
}
