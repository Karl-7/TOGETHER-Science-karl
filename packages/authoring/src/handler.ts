/**
 * Server handler for assisted authoring. HTTP-agnostic: returns {status, body} for the Vercel function and the
 * local dev server to send. It never throws, never logs the key, and sends the model only the teacher's intent,
 * the station profile and the teacher's own base manifest.
 */
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { compile, parseManifest } from '@together/compiler';
import { ExperimentManifest, StationProfile, type CompileReport, type CompilerDiagnostic, type ModuleDescriptor } from '@together/protocol';
import { AUTHOR_SYSTEM_PROMPT, buildRepairMessage, buildUserMessage } from './prompt';
import { AUTHOR_OUTPUT_SCHEMA, fromWire } from './schema';
import { RateLimiter, SpendTracker, costUsd, worstCaseUsd, type TokenUsage } from './limits';
import { MODULE_REGISTRY } from './registry';

export const MAX_INTENT_CHARS = 1000;
const MAX_BASE_JSON_CHARS = 100_000;
const MAX_STATION_CHANNELS = 64;

export const DEFAULT_MODEL = 'claude-opus-5-5';
const DEFAULT_CAP_USD = 2;
const DEFAULT_MAX_TOKENS = 12_000;
/** Non-streaming requests stay at or under this so they finish inside HTTP timeouts. */
const MAX_TOKENS_CEILING = 16_000;
const MIN_TOKENS_FLOOR = 2_000;
const EFFORTS = ['low', 'medium', 'high'] as const;
type Effort = (typeof EFFORTS)[number];

export const authorRequestSchema = z
  .object({
    intent: z.string().trim().min(3, 'Describe the investigation in a few words.').max(MAX_INTENT_CHARS),
    station: StationProfile.refine((s) => s.channels.length <= MAX_STATION_CHANNELS, 'Too many channels.').optional(),
    base: ExperimentManifest.refine((m) => JSON.stringify(m).length <= MAX_BASE_JSON_CHARS, 'Base manifest is too large.').optional(),
    locale: z
      .string()
      .regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/, 'Use a language tag such as "en" or "sv-SE".')
      .optional(),
  })
  .strict();
export type AuthorRequest = z.infer<typeof authorRequestSchema>;

/** Environment variables read by the handler. Anything else in the environment is ignored. */
export interface AuthorEnv {
  ANTHROPIC_API_KEY?: string;
  AUTHORING_OFF?: string;
  AUTHORING_MODEL?: string;
  AUTHORING_DAILY_CAP_USD?: string;
  AUTHORING_MAX_TOKENS?: string;
  AUTHORING_EFFORT?: string;
  AUTHORING_RATE_PER_MIN?: string;
  AUTHORING_RATE_PER_DAY?: string;
  /** Extra origins allowed to call POST /api/author, comma-separated (the site's own origin is always allowed). */
  AUTHORING_ALLOWED_ORIGINS?: string;
  [key: string]: string | undefined;
}

export interface AuthoringConfig {
  available: boolean;
  reason?: 'off' | 'no-key';
  model: string;
  capUsd: number;
  maxTokens: number;
  effort: Effort;
  perMinute: number;
  perDay: number;
}

const num = (v: string | undefined, fallback: number) => {
  const n = v === undefined || v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function authoringConfig(env: AuthorEnv): AuthoringConfig {
  const off = ['1', 'true', 'yes', 'on'].includes((env.AUTHORING_OFF ?? '').trim().toLowerCase());
  const key = (env.ANTHROPIC_API_KEY ?? '').trim();
  const effort = (env.AUTHORING_EFFORT ?? '').trim() as Effort;
  return {
    available: !off && key !== '',
    reason: off ? 'off' : key === '' ? 'no-key' : undefined,
    model: (env.AUTHORING_MODEL ?? '').trim() || DEFAULT_MODEL,
    capUsd: Math.max(0, num(env.AUTHORING_DAILY_CAP_USD, DEFAULT_CAP_USD)),
    maxTokens: Math.round(clamp(num(env.AUTHORING_MAX_TOKENS, DEFAULT_MAX_TOKENS), MIN_TOKENS_FLOOR, MAX_TOKENS_CEILING)),
    effort: EFFORTS.includes(effort) ? effort : 'low',
    perMinute: Math.max(1, Math.round(num(env.AUTHORING_RATE_PER_MIN, 10))),
    perDay: Math.max(1, Math.round(num(env.AUTHORING_RATE_PER_DAY, 60))),
  };
}

/** Public status for /api/health. Never includes the key. */
export function authoringStatus(env: AuthorEnv, state: AuthorState = defaultState(env)) {
  const cfg = authoringConfig(env);
  const spent = state.spend.spentToday();
  return {
    authoring: cfg.available && spent < cfg.capUsd ? 'available' : 'unavailable',
    reason: cfg.reason ?? (spent >= cfg.capUsd ? 'daily-cap' : undefined),
    model: cfg.model,
  };
}

// ---------------------------------------------------------------------------------------------
// State, client and parser seams (injected in tests).
// ---------------------------------------------------------------------------------------------

export interface AuthorState {
  spend: SpendTracker;
  limiter: RateLimiter;
}

export function createAuthorState(env: AuthorEnv, now: () => number = Date.now): AuthorState {
  const cfg = authoringConfig(env);
  return { spend: new SpendTracker(now), limiter: new RateLimiter(cfg.perMinute, cfg.perDay, now) };
}

let sharedState: AuthorState | undefined;
function defaultState(env: AuthorEnv): AuthorState {
  return (sharedState ??= createAuthorState(env));
}

type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type BetaContentBlock = Anthropic.Beta.Messages.BetaContentBlock;

/** The slice of the SDK client the handler uses. */
export interface AuthorClient {
  beta: { messages: { create(params: CreateParams): PromiseLike<BetaMessage> } };
}

export type ParseManifestFn = (input: unknown) => { manifest?: ExperimentManifest; diagnostics: CompilerDiagnostic[] };

export interface AuthorContext {
  /** Client IP for rate limiting. */
  ip?: string;
  client?: AuthorClient;
  state?: AuthorState;
  parse?: ParseManifestFn;
  /** Module registry for compiles without a station (defaults to registry/modules). */
  registry?: ModuleDescriptor[];
}

// ---------------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------------

export interface AuthorUsage extends TokenUsage {
  costUsd: number;
  attempts: number;
}

export interface AuthorSuccess {
  manifest: ExperimentManifest;
  rationale: string;
  questions: string[];
  usage: AuthorUsage;
  model: string;
  /** The compiler's independent check of the draft (against the station when given, else the registry). */
  report?: CompileReport;
  /** Parse diagnostics followed by the compile report's diagnostics. */
  diagnostics: CompilerDiagnostic[];
}

export type AuthorErrorCode =
  | 'invalid-request'
  | 'authoring-unavailable'
  | 'rate-limited'
  | 'authoring-declined'
  | 'authoring-incomplete'
  | 'manifest-invalid'
  | 'upstream-error';

export interface AuthorErrorBody {
  error: AuthorErrorCode;
  message: string;
  reason?: string;
  retryAfterS?: number;
  issues?: Array<{ path: string; message: string }>;
  diagnostics?: CompilerDiagnostic[];
}

export type AuthorResult = { status: 200; body: AuthorSuccess } | { status: number; body: AuthorErrorBody };

const fail = (status: number, body: AuthorErrorBody): AuthorResult => ({ status, body });

const UNAVAILABLE_MESSAGE: Record<string, string> = {
  off: 'Assisted authoring is switched off. Author the experiment manually.',
  'no-key': 'Assisted authoring is not configured. Author the experiment manually.',
  'daily-cap': "Today's assisted-authoring budget is used up. Author the experiment manually or try tomorrow.",
  'upstream-busy': 'The drafting service is busy. Try again shortly or author manually.',
  'upstream-auth': 'Assisted authoring is not configured correctly. Author the experiment manually.',
};

function redact(text: string, secret: string): string {
  return secret ? text.split(secret).join('[redacted]') : text;
}

// ---------------------------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------------------------

interface Draft {
  manifest: unknown;
  rationale: string;
  questions: string[];
}

function readDraft(content: BetaContentBlock[]): Draft | undefined {
  const text = content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  try {
    const obj = JSON.parse(text) as Partial<Draft>;
    if (!obj || typeof obj !== 'object') return undefined;
    return {
      manifest: obj.manifest,
      rationale: typeof obj.rationale === 'string' ? obj.rationale : '',
      questions: Array.isArray(obj.questions) ? obj.questions.filter((q): q is string => typeof q === 'string') : [],
    };
  } catch {
    return undefined;
  }
}

/** Convert the wire draft to a canonical manifest object and fill the server-owned fields. */
function completeManifest(wire: unknown, base: ExperimentManifest | undefined): unknown {
  const m = fromWire(wire) as Record<string, unknown>;
  if (!m || typeof m !== 'object') return m;
  if (m.learning && typeof m.learning === 'object') {
    (m.learning as Record<string, unknown>).curriculum = base?.learning.curriculum ?? [];
  }
  const id = typeof m.id === 'string' ? m.id : undefined;
  const parent = base && base.id !== id ? { id: base.id, version: base.version } : base?.provenance.parent;
  m.provenance = {
    authors: base?.provenance.authors ?? ['Teacher'],
    license: base?.provenance.license ?? 'CC-BY-4.0',
    ...(parent ? { parent } : {}),
    createdWith: 'studio-ai-assisted',
    changelog: base?.provenance.changelog ?? [],
  };
  m.status = { validation: 'draft', hardwareTested: [], reviewedBy: [] };
  return m;
}

function addUsage(total: AuthorUsage, msg: BetaMessage): number {
  const u: TokenUsage = {
    inputTokens: msg.usage.input_tokens ?? 0,
    outputTokens: msg.usage.output_tokens ?? 0,
    cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: msg.usage.cache_creation_input_tokens ?? 0,
  };
  const cost = costUsd(msg.model, u);
  total.inputTokens += u.inputTokens;
  total.outputTokens += u.outputTokens;
  total.cacheReadTokens += u.cacheReadTokens;
  total.cacheWriteTokens += u.cacheWriteTokens;
  total.costUsd += cost;
  total.attempts += 1;
  return cost;
}

function upstreamFailure(err: unknown, key: string): AuthorResult {
  const status = err instanceof Anthropic.APIError ? err.status : undefined;
  // Log only the class and status: messages can echo request details.
  console.error(redact(`authoring: upstream call failed (${err instanceof Error ? err.name : 'unknown'}${status ? ` ${status}` : ''})`, key));
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return fail(503, { error: 'authoring-unavailable', reason: 'upstream-auth', message: UNAVAILABLE_MESSAGE['upstream-auth']! });
  }
  if (err instanceof Anthropic.RateLimitError || (typeof status === 'number' && status >= 500)) {
    return fail(503, { error: 'authoring-unavailable', reason: 'upstream-busy', message: UNAVAILABLE_MESSAGE['upstream-busy']! });
  }
  return fail(502, { error: 'upstream-error', message: 'The draft could not be generated. Author the experiment manually.' });
}

function compileDraft(manifest: ExperimentManifest, station: StationProfile | undefined, registry: ModuleDescriptor[]): CompileReport | undefined {
  try {
    return compile(manifest, { station, registry });
  } catch (err) {
    console.error(`authoring: compile failed (${err instanceof Error ? err.name : 'unknown'})`);
    return undefined;
  }
}

export async function handleAuthor(request: unknown, env: AuthorEnv, ctx: AuthorContext = {}): Promise<AuthorResult> {
  // 1. Validate input before looking at configuration.
  const parsed = authorRequestSchema.safeParse(request);
  if (!parsed.success) {
    return fail(400, {
      error: 'invalid-request',
      message: 'The request is not valid.',
      issues: parsed.error.issues.slice(0, 20).map((i) => ({ path: '/' + i.path.join('/'), message: i.message })),
    });
  }
  const req = parsed.data;

  // 2. Configuration and kill switch.
  const cfg = authoringConfig(env);
  if (!cfg.available) {
    return fail(503, { error: 'authoring-unavailable', reason: cfg.reason, message: UNAVAILABLE_MESSAGE[cfg.reason ?? 'no-key']! });
  }
  const key = (env.ANTHROPIC_API_KEY ?? '').trim();

  try {
    // 3. Per-IP rate limit.
    const state = ctx.state ?? defaultState(env);
    const retryAfterS = state.limiter.take(ctx.ip ?? 'unknown');
    if (retryAfterS > 0) {
      return fail(429, { error: 'rate-limited', retryAfterS, message: `Too many drafts. Try again in ${retryAfterS} s.` });
    }

    const client: AuthorClient = ctx.client ?? new Anthropic({ apiKey: key, maxRetries: 1, timeout: 55_000 });
    const parse = ctx.parse ?? (parseManifest as ParseManifestFn);
    const schemaChars = JSON.stringify(AUTHOR_OUTPUT_SCHEMA).length;
    const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: 'user', content: buildUserMessage(req) }];
    const usage: AuthorUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, attempts: 0 };
    let lastDiagnostics: CompilerDiagnostic[] = [];
    let model = cfg.model;

    for (let attempt = 1; attempt <= 2; attempt++) {
      // 4. Reserve the worst case under the daily cap before calling.
      const promptChars = AUTHOR_SYSTEM_PROMPT.length + schemaChars + JSON.stringify(messages).length;
      const reserveUsd = worstCaseUsd(cfg.model, Math.ceil(promptChars / 3), cfg.maxTokens);
      const settle = state.spend.reserve(reserveUsd, cfg.capUsd);
      if (!settle) {
        if (attempt === 1) {
          return fail(503, { error: 'authoring-unavailable', reason: 'daily-cap', message: UNAVAILABLE_MESSAGE['daily-cap']! });
        }
        break;
      }

      let msg: BetaMessage;
      try {
        msg = await client.beta.messages.create({
          model: cfg.model,
          max_tokens: cfg.maxTokens,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: [{ type: 'text', text: AUTHOR_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
          messages,
          output_config: { effort: cfg.effort, format: { type: 'json_schema', schema: AUTHOR_OUTPUT_SCHEMA } },
        });
      } catch (err) {
        settle(0);
        return upstreamFailure(err, key);
      }
      settle(addUsage(usage, msg));
      model = msg.model;

      if (msg.stop_reason === 'refusal') {
        return fail(422, { error: 'authoring-declined', message: 'This request cannot be drafted. Rephrase it or author manually.' });
      }
      if (msg.stop_reason === 'max_tokens') {
        return fail(502, { error: 'authoring-incomplete', message: 'The draft was too long to finish. Narrow the request or author manually.' });
      }

      // 5. The compiler's parser decides validity, never the model.
      const draft = readDraft(msg.content);
      let result: ReturnType<ParseManifestFn>;
      if (!draft) {
        result = { diagnostics: [{ severity: 'error', code: 'OUTPUT_NOT_JSON', path: '', message: 'Output was not a JSON object.', remedies: [] }] };
      } else {
        result = parse(completeManifest(draft.manifest, req.base));
      }
      const errors = result.diagnostics.filter((d) => d.severity === 'error');
      if (draft && result.manifest && errors.length === 0) {
        // 6. Independent compile: the Studio shows this check next to the draft.
        const report = compileDraft(result.manifest, req.station, ctx.registry ?? MODULE_REGISTRY);
        return {
          status: 200,
          body: {
            manifest: result.manifest,
            rationale: draft.rationale,
            questions: draft.questions,
            usage,
            model,
            report,
            diagnostics: [...result.diagnostics, ...(report?.diagnostics ?? [])],
          },
        };
      }
      lastDiagnostics = errors.length ? errors : result.diagnostics;
      // 7. One retry, showing the model the parse diagnostics.
      messages.push({ role: 'assistant', content: msg.content as Anthropic.Beta.Messages.BetaContentBlockParam[] });
      messages.push({ role: 'user', content: buildRepairMessage(lastDiagnostics) });
    }

    return fail(422, {
      error: 'manifest-invalid',
      message: 'The draft did not pass the manifest check. Author manually or rephrase the request.',
      diagnostics: lastDiagnostics.slice(0, 50),
    });
  } catch (err) {
    // Unexpected local failure: report without details that could carry secrets.
    console.error(redact(`authoring: internal error (${err instanceof Error ? err.name : 'unknown'})`, key));
    return fail(500, { error: 'upstream-error', message: 'The draft could not be generated. Author the experiment manually.' });
  }
}
