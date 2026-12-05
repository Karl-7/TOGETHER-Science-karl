/**
 * Lab creation and editing, transport-agnostic. `prepareCreateLab` runs every check that needs no network
 * (request shape, kill switch, key, per-IP rate, daily call budget) and either refuses or returns a job; the
 * job streams progress through `emit` and resolves to {status, body}. It never throws and never logs the key.
 */
import Anthropic from '@anthropic-ai/sdk';
import { sanitizePartialLabSpec, validateLabSpec, type LabSpec } from '@together/labspec';
import { parsePartialJson } from './partial';
import { LABGEN_SYSTEM_PROMPT, buildCreateMessage, buildPatchMessage, buildPatchRepairMessage, buildQualityRepairMessage, buildRefineMessage, buildRepairMessage, toWire, type SearchSnippet } from './prompt';
import { LABSPEC_OUTPUT_SCHEMA, TEXTBOOK_LABSPEC_OUTPUT_SCHEMA, cleanWireBoard } from './schema';
import { DailyCounter, RateLimiter } from './limits';
import { SEARCH_TIMEOUT_MS, searchSources, type FetchFn } from './search';
import { applyPatch, readOps, readPatchReply } from './patch';
import { BudgetError, CostBudget } from './cost';
import { ChatLineSchema, checkPlan, checkPlanTurn, plannedInputKinds, planBoard, planOutputSchema, type ChatLine, type Plan } from './plan/plan';
import { assignPorts, type PortsResult } from './plan/ports';
import { planSystemPrompt, buildPlanMessage, buildPlanRepairMessage } from './plan/prompt';
import { checkTextbookCoverage, issuesToFix, needsRepair, standardCheck, withTextbookCoverage, type QualityChecker, type QualityReport } from './quality';
import { PEP_LIBRARY, findPepEntry, pepSourceTitle, type PepEntry, type PepLibrary } from './pep/library';
import { buildPickMessage, pickOutputSchema, pickSystemPrompt, readPick } from './pep/pick';

export type { QualityChecker, QualityIssue, QualityReport } from './quality';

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
  LABGEN_SEARCH_MS?: string;
  /** Log speed, token counts and duration of each model call (never the request or the key). */
  LABGEN_DEBUG?: string;
  LABGEN_DAILY_CALLS?: string;
  LABGEN_RATE_PER_MIN?: string;
  LABGEN_RATE_PER_DAY?: string;
  LABGEN_MAX_TOKENS?: string;
  /** Most one lab request may cost, in US dollars (default 5). */
  LABGEN_MAX_USD?: string;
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
  /** Time box for the grounding search; 0 skips it. */
  searchMs: number;
  dailyCalls: number;
  perMinute: number;
  perDay: number;
  maxTokens: number;
  /** Dollar cap on one request, all its model calls together. */
  maxUsd: number;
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
    // Fast output mode is on unless LABGEN_FAST is set to something other than a yes value.
    fast: (env.LABGEN_FAST ?? '').trim() === '' ? true : flag(env.LABGEN_FAST),
    search: (env.TAVILY_API_KEY ?? '').trim() !== '',
    searchMs: Math.round(clamp(num(env.LABGEN_SEARCH_MS, SEARCH_TIMEOUT_MS), 0, 5000)),
    dailyCalls: Math.max(0, Math.round(num(env.LABGEN_DAILY_CALLS, 200))),
    perMinute: Math.max(1, Math.round(num(env.LABGEN_RATE_PER_MIN, 10))),
    perDay: Math.max(1, Math.round(num(env.LABGEN_RATE_PER_DAY, 100))),
    maxTokens: Math.round(clamp(num(env.LABGEN_MAX_TOKENS, 8000), 1000, 16_000)),
    maxUsd: Math.max(0, num(env.LABGEN_MAX_USD, 5)),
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
  beta: { messages: { stream(params: Omit<StreamParams, 'stream'>, options?: { signal?: AbortSignal; maxRetries?: number }): LabStream } };
}

export interface LabContext {
  ip?: string;
  client?: LabClient;
  state?: LabgenState;
  fetch?: FetchFn;
  /** Aborts the job, for example when the browser disconnects. */
  signal?: AbortSignal;
  /** The Lab Standard check run on every finished lab; null turns the quality gate off. Defaults to the shared one. */
  quality?: QualityChecker | null;
  /** The textbook experiments labs are grounded on. Defaults to the shipped library; empty turns grounding off. */
  pep?: PepLibrary;
}

// ---------------------------------------------------------------------------------------------
// Results and events
// ---------------------------------------------------------------------------------------------

/** A reference shown next to the lab. url is "" for a printed source (the textbook experiment the lab follows). */
export interface LabSource {
  title: string;
  url: string;
}

/** `quality` reports the Lab Standard check: round 0 for the lab as written, round 1 after the repair round. */
export type LabEvent = { type: 'status'; text: string } | { type: 'partial'; spec: LabSpec } | { type: 'quality'; report: QualityReport; round: 0 | 1 };

export type LabErrorCode = 'invalid-request' | 'unavailable' | 'rate-limited' | 'declined' | 'incomplete' | 'invalid-spec' | 'invalid-plan' | 'timeout' | 'upstream-error' | 'over-budget';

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
  /** The Lab Standard report for `spec`, when the check ran. */
  quality?: QualityReport;
}

/** One planning turn: the spoken reply, the plan so far, and where its parts go (computed here). */
export interface PlanSuccessBody {
  reply: string;
  plan: Plan;
  ports: PortsResult;
}

export type LabResult = { status: 200; body: LabSuccessBody | PlanSuccessBody } | { status: number; body: LabErrorBody };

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
  /** 'plan' is one turn of the planning conversation instead of a lab. */
  mode?: 'plan';
  refine?: LabSpec;
  /** Plan mode: the plan so far. Build mode: the agreed plan the new lab follows. */
  plan?: Plan;
  /** Plan mode: the conversation before this turn. */
  history?: ChatLine[];
}

function parseRequest(body: unknown): LabRequest | LabErrorBody {
  const bad = (message: string): LabErrorBody => ({ error: 'invalid-request', message });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('The body must be a JSON object.');
  const b = body as Record<string, unknown>;
  if (typeof b.prompt !== 'string') return bad('Describe the lab in "prompt".');
  const prompt = b.prompt.replace(/\s+/g, ' ').trim();
  if (prompt.length < 3) return bad('Describe the lab in a few words.');
  if (prompt.length > MAX_PROMPT_CHARS) return bad(`Keep the request under ${MAX_PROMPT_CHARS} characters.`);
  if (b.mode !== undefined && b.mode !== 'plan') return bad('"mode" is "plan" or left out.');
  const mode = b.mode === 'plan' ? ('plan' as const) : undefined;
  let plan: Plan | undefined;
  let history: ChatLine[] | undefined;
  const given = (v: unknown) => v !== undefined && v !== null;
  if (given(b.plan) || given(b.history)) {
    let size = 0;
    try {
      size = JSON.stringify([b.plan ?? null, b.history ?? null]).length;
    } catch {
      return bad('The plan or the conversation is not valid JSON.');
    }
    if (size > MAX_REFINE_JSON_CHARS) return bad('The conversation is too long. Start over or open the lab.');
  }
  if (given(b.plan)) {
    const checked = checkPlan(b.plan);
    if (!checked.ok) return { ...bad('The plan did not pass the checks.'), errors: checked.errors.slice(0, 20) };
    plan = checked.plan;
  }
  if (given(b.history)) {
    if (mode !== 'plan') return bad('"history" belongs to plan mode.');
    const lines = ChatLineSchema.array().safeParse(b.history);
    if (!lines.success) return bad('"history" is a list of {role: "teacher" | "assistant", text}.');
    history = lines.data;
  }
  if (mode === 'plan' || plan) {
    if (given(b.refine)) return bad('A plan is for a new lab: leave out "refine".');
    return { prompt, mode, plan, history };
  }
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

/**
 * The server owns id and version: a new lab gets a slug of its title, an edited lab keeps its id. It owns the textbook
 * id too: a new lab names the experiment it was built from, and only that one.
 */
function finish(raw: unknown, refine: LabSpec | undefined, textbook?: PepEntry): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const o: Record<string, unknown> = { ...(raw as Record<string, unknown>), version: 1 };
  if (refine) o.id = refine.id;
  else delete o.id;
  if (textbook && o.textbook && typeof o.textbook === 'object' && !Array.isArray(o.textbook)) o.textbook = { ...(o.textbook as Record<string, unknown>), id: textbook.id };
  else if (!refine) delete o.textbook;
  if ('board' in o) {
    const board = cleanWireBoard(o.board);
    if (board) o.board = board;
    else delete o.board;
  }
  return o;
}

function upstreamFailure(err: unknown, secrets: string[], aborted: boolean): LabResult {
  if (err instanceof BudgetError) {
    return fail(422, { error: 'over-budget', message: 'This lab would cost more than the limit for one request. Try a shorter request.' });
  }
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

  return { ok: true, run: (emit) => (req.mode === 'plan' ? runPlanJob : runJob)(req, cfg, env, state, ctx, emit ?? (() => {})) };
}

/** Fast mode has its own rate limit and capacity: a 429 or 529 there is retried at standard speed. */
function isCapacityError(err: unknown): boolean {
  return err instanceof Anthropic.RateLimitError || (err instanceof Anthropic.APIError && err.status === 529);
}

/** Model calls one request may make: the draft or patch, a retry or fallback, a repair, and a quality repair. */
const MAX_CALLS = 5;
/** Without a plan, choosing the textbook experiment is one more call. */
const PICK_CALLS = 1;

/** A patch or a plan is a few hundred tokens; this only bounds a reply that goes wrong. */
const PATCH_MAX_TOKENS = 4000;

const DECLINED: LabErrorBody = { error: 'declined', message: 'This request cannot be turned into a lab. Try describing a science topic.' };

type Params = Omit<StreamParams, 'stream'>;

/** What one request needs to talk to the model: a deadline, the call budget, request parameters and a streamed call. */
function openSession(cfg: LabgenConfig, env: LabgenEnv, state: LabgenState, ctx: LabContext, emit: (ev: LabEvent) => void, maxCalls = MAX_CALLS) {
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
  const client: LabClient = ctx.client ?? (new Anthropic({ apiKey: key, maxRetries: 1 }) as unknown as LabClient);
  // prepareCreateLab counted the first call; every later call counts again. At most maxCalls per request.
  let counted = true;
  let made = 0;
  const takeCall = () => {
    if (made >= maxCalls) return false;
    if (counted) counted = false;
    else if (!state.calls.take(cfg.dailyCalls)) return false;
    made++;
    return true;
  };
  /** Request parameters; `schema` turns on structured output. */
  const params = (system: string, messages: MessageParam[], schema: Record<string, unknown> | undefined, maxTokens: number): Params => ({
    model: cfg.model,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages,
    output_config: schema ? { effort: cfg.effort, format: { type: 'json_schema', schema } } : { effort: cfg.effort },
    ...(cfg.fast ? { speed: 'fast' as const } : {}),
  });
  const debug = flag(env.LABGEN_DEBUG);
  const budget = new CostBudget(cfg.maxUsd);
  /** One streamed call. In fast mode a capacity error fails fast and the call runs again at standard speed. */
  const callModel = async (p0: Params, onSnapshot: (snapshot: string) => void): Promise<BetaMessage> => {
    const once = (asked: Params) => {
      const fast = asked.speed === 'fast';
      const inputChars = JSON.stringify([asked.system ?? '', asked.messages, asked.output_config ?? '']).length;
      const p = { ...asked, max_tokens: budget.maxTokens(asked.model, fast, inputChars, asked.max_tokens) };
      const stream = client.beta.messages.stream(p, { signal: deadline.signal, ...(p.speed ? { maxRetries: 0 } : {}) });
      stream.on('text', (_delta, snapshot) => onSnapshot(snapshot));
      const t0 = Date.now();
      return stream.finalMessage().then((m) => {
        budget.charge(asked.model, fast, m.usage);
        if (!debug) return m;
        const u = m.usage as unknown as Record<string, unknown>;
        console.log(`labgen: ${String(u.speed ?? 'standard')} out=${String(u.output_tokens)} in=${String(u.input_tokens)} cached=${String(u.cache_read_input_tokens ?? 0)} ${Date.now() - t0} ms, $${budget.spentUsd().toFixed(3)} spent`);
        return m;
      });
    };
    try {
      return await once(p0);
    } catch (err) {
      if (!p0.speed || deadline.signal.aborted || !isCapacityError(err)) throw err;
      const { speed: _speed, ...standard } = p0;
      return once(standard);
    }
  };
  const close = () => {
    clearTimeout(timer);
    ctx.signal?.removeEventListener('abort', onAbort);
  };
  return { searchKey, secrets, deadline, safeEmit, takeCall, params, callModel, debug, close };
}

async function runJob(req: LabRequest, cfg: LabgenConfig, env: LabgenEnv, state: LabgenState, ctx: LabContext, emit: (ev: LabEvent) => void): Promise<LabResult> {
  const library = ctx.pep ?? PEP_LIBRARY;
  // A new lab follows a textbook experiment when one matches: the plan carries the planner's choice; without a plan,
  // one small call chooses (alongside the search).
  const pick = !req.refine && !req.plan && library.length > 0;
  const { searchKey, secrets, deadline, safeEmit, takeCall, params, callModel, debug, close } = openSession(cfg, env, state, ctx, emit, MAX_CALLS + (pick ? PICK_CALLS : 0));
  let textbook: PepEntry | undefined = req.plan ? findPepEntry(library, req.plan.textbook) : undefined;
  const request = (messages: MessageParam[], format: boolean, maxTokens: number) =>
    params(LABGEN_SYSTEM_PROMPT, messages, format ? (textbook ? TEXTBOOK_LABSPEC_OUTPUT_SCHEMA : LABSPEC_OUTPUT_SCHEMA) : undefined, maxTokens);
  // A lab built from the agreed plan must read what the planned sensors measure.
  const kinds = req.plan ? plannedInputKinds(req.plan) : [];
  const checkLab = (doc: unknown): ReturnType<typeof validateLabSpec> => {
    const c = validateLabSpec(finish(doc, req.refine, textbook));
    if (!c.ok || kinds.length === 0 || kinds.includes(c.spec.input.kind)) return c;
    return { ok: false, errors: [`input.kind: the agreed plan's sensors measure ${kinds.join(' or ')}, not ${c.spec.input.kind}`] };
  };

  try {
    // 4. Optional grounding search, time-boxed, new labs only; the textbook pick runs at the same time. A pick that
    // fails for any reason means no textbook experiment.
    let snippets: SearchSnippet[] = [];
    const choosing = pick && takeCall() ? choose() : undefined;
    if (!req.refine && cfg.search && cfg.searchMs > 0) {
      safeEmit({ type: 'status', text: 'Searching sources' });
      const fetchFn = ctx.fetch ?? (globalThis.fetch as unknown as FetchFn);
      snippets = await searchSources(req.prompt, searchKey, fetchFn, cfg.searchMs);
    }
    if (choosing) textbook = await choosing;
    // The textbook experiment comes first, then the web sources.
    const sources: LabSource[] = [...(textbook ? [{ title: pepSourceTitle(textbook), url: '' }] : []), ...snippets.map((s) => ({ title: s.title, url: s.url }))];
    // Facts may only cite URLs the search returned, or that the lab being edited already cited.
    const allowed = new Set([...snippets.map((s) => s.url), ...(req.refine?.facts ?? []).flatMap((f) => (f.source ? [f.source] : []))]);
    const cite = (spec: LabSpec): LabSpec => ({ ...spec, facts: spec.facts.map((f) => (f.source && !allowed.has(f.source) ? { text: f.text } : f)) });
    const answer = (spec: LabSpec, quality?: QualityReport): LabResult => ({ status: 200, body: quality ? { spec, sources, quality } : { spec, sources } });
    const checkQuality = ctx.quality === undefined ? standardCheck() : ctx.quality;
    const rate = (spec: LabSpec): QualityReport | undefined => {
      try {
        const report = checkQuality?.(spec);
        return report && textbook ? withTextbookCoverage(report, checkTextbookCoverage(spec, textbook)) : report;
      } catch {
        return undefined;
      }
    };
    // The quality gate: check the validated lab against the Lab Standard and, when it falls short, run one repair
    // round as a patch within the same call and dollar budget. Whichever version scores higher is kept; a repair
    // that fails for any reason keeps the lab as it was.
    const success = async (validated: LabSpec): Promise<LabResult> => {
      const spec = cite(validated);
      if (!checkQuality) return answer(spec);
      safeEmit({ type: 'status', text: 'Checking the lab against the standard' });
      const report = rate(spec);
      if (!report) return answer(spec);
      safeEmit({ type: 'quality', report, round: 0 });
      const issues = issuesToFix(report);
      if (!needsRepair(report) || issues.length === 0 || deadline.signal.aborted || !takeCall()) return answer(spec, report);
      safeEmit({ type: 'status', text: `Fixing ${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}` });
      let fix: BetaMessage;
      try {
        fix = await callModel(request([{ role: 'user', content: buildQualityRepairMessage(spec, issues) }], false, Math.min(cfg.maxTokens, PATCH_MAX_TOKENS)), () => {});
      } catch (err) {
        if (debug) console.log(`labgen: quality repair skipped (${err instanceof BudgetError ? 'over budget' : err instanceof Error ? err.name : 'unknown'})`);
        return answer(spec, report);
      }
      if (fix.stop_reason === 'refusal' || fix.stop_reason === 'max_tokens') return answer(spec, report);
      const reply = readPatchReply(parseOutput(readText(fix)));
      const r = reply.kind === 'ops' ? applyPatch(toWire(spec), reply.ops) : reply.kind === 'lab' ? { ok: true as const, doc: reply.lab } : undefined;
      const checked = r?.ok ? checkLab(r.doc) : undefined;
      if (!checked?.ok) {
        if (debug) console.log(`labgen: quality repair did not validate (${r && !r.ok ? r.error : checked && !checked.ok ? checked.errors.slice(0, 2).join(' | ') : reply.kind})`);
        return answer(spec, report);
      }
      const fixed = cite(checked.spec);
      const after = rate(fixed);
      if (!after) return answer(spec, report);
      safeEmit({ type: 'quality', report: after, round: 1 });
      if (debug) console.log(`labgen: quality ${report.score} -> ${after.score}`);
      return after.score > report.score ? answer(fixed, after) : answer(spec, report);
    };
    safeEmit({ type: 'status', text: req.refine ? 'Updating the lab' : 'Designing the lab' });

    // 5. Edits: ask for a patch first, apply it here and stream each step. Fall back to a full rewrite when the
    // patch does not apply or the result does not validate.
    if (req.refine) {
      takeCall();
      const refine = req.refine;
      const base = toWire(refine);
      const refineValid = validateLabSpec(refine).ok;
      let working = base;
      let applied = 0;
      let broken = false;
      let lastJson = '';
      const show = (doc: Record<string, unknown>) => {
        const checked = validateLabSpec(finish(doc, refine));
        // Show only states that validate, so a half-applied rename never blanks part of the scene.
        const spec = checked.ok ? checked.spec : refineValid ? null : sanitizePartialLabSpec(finish(doc, refine));
        if (!spec) return;
        const json = JSON.stringify(spec);
        if (json === lastJson) return;
        lastJson = json;
        safeEmit({ type: 'partial', spec });
      };
      const onSnapshot = (snapshot: string) => {
        if (broken) return;
        const parsed = parsePartialJson(snapshot);
        const value = parsed?.value as { ops?: unknown } | undefined;
        const ops = readOps(value);
        if (!parsed || !ops || !Array.isArray(value?.ops)) return;
        // The last operation in an unfinished reply may still be growing.
        const ready = Math.min(ops.length, parsed.complete ? value.ops.length : value.ops.length - 1);
        if (ready <= applied) return;
        const r = applyPatch(working, ops.slice(applied, ready));
        applied = ready;
        if (!r.ok) {
          broken = true;
          return;
        }
        working = r.doc;
        show(working);
      };

      let msg: BetaMessage | undefined;
      try {
        msg = await callModel(request([{ role: 'user', content: buildPatchMessage(req.prompt, refine) }], false, Math.min(cfg.maxTokens, PATCH_MAX_TOKENS)), onSnapshot);
      } catch (err) {
        if (!(err instanceof Anthropic.BadRequestError) || deadline.signal.aborted) return upstreamFailure(err, secrets, deadline.signal.aborted);
      }
      if (msg?.stop_reason === 'refusal') return fail(422, DECLINED);
      if (msg && msg.stop_reason !== 'max_tokens') {
        const reply = readPatchReply(parseOutput(readText(msg)));
        let doc: Record<string, unknown> | undefined;
        if (reply.kind === 'ops') {
          const r = applyPatch(base, reply.ops);
          if (r.ok) doc = r.doc;
        } else if (reply.kind === 'lab') {
          doc = reply.lab;
        }
        if (doc) {
          const checked = validateLabSpec(finish(doc, refine));
          if (checked.ok) return await success(checked.spec);
        }
      }
      safeEmit({ type: 'status', text: 'Rewriting the lab' });
    }

    // 6. New labs, and edits whose patch failed: the whole lab, streamed, with one repair round.
    const messages: MessageParam[] = [
      { role: 'user', content: req.refine ? buildRefineMessage(req.prompt, req.refine) : buildCreateMessage(req.prompt, snippets, req.plan, textbook) },
    ];
    let useFormat = true;
    let repaired = false;
    let lastErrors: string[] = [];

    for (let call = 1; call <= MAX_CALLS; call++) {
      if (!takeCall()) {
        if (call === 1) return fail(503, unavailable('daily-cap'));
        break;
      }
      const params = request(messages, useFormat, cfg.maxTokens);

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
        const spec = sanitizePartialLabSpec(finish(value, req.refine, textbook));
        if (!spec || (!spec.title && spec.scene.objects.length === 0)) return;
        const json = JSON.stringify(spec);
        if (json === lastPartialJson) return;
        lastPartialJson = json;
        safeEmit({ type: 'partial', spec });
      };
      try {
        msg = await callModel(params, (snapshot) => {
          const now = Date.now();
          if (now - lastPartialAt < 150) return;
          lastPartialAt = now;
          sendPartial(snapshot);
        });
      } catch (err) {
        // A schema the API will not accept must not take the assistant down: retry once without it.
        if (useFormat && err instanceof Anthropic.BadRequestError && !deadline.signal.aborted) {
          useFormat = false;
          continue;
        }
        return upstreamFailure(err, secrets, deadline.signal.aborted);
      }

      if (msg.stop_reason === 'refusal') return fail(422, DECLINED);
      const text = readText(msg);
      let raw = parseOutput(text);
      if (msg.stop_reason === 'max_tokens') raw = parsePartialJson(text)?.value;
      const checked = checkLab(raw);
      if (checked.ok) return await success(checked.spec);
      if (msg.stop_reason === 'max_tokens') {
        return fail(502, { error: 'incomplete', message: 'The lab was too large to finish. Try a simpler request.' });
      }
      lastErrors = raw === undefined ? ['spec: the reply was not a JSON object'] : checked.errors;
      if (debug) console.log(`labgen: validation failed (${lastErrors.length}): ${lastErrors.slice(0, 3).join(' | ')}`);
      if (repaired) break;
      repaired = true;
      // One repair round, showing the model what failed: first as a quick patch against the lab just written,
      // then, if that does not validate, as a whole corrected lab.
      safeEmit({ type: 'status', text: 'Checking the details' });
      messages.push({ role: 'assistant', content: text || '{}' });
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && takeCall()) {
        let fix: BetaMessage | undefined;
        try {
          fix = await callModel(request([...messages, { role: 'user', content: buildPatchRepairMessage(lastErrors.slice(0, 20)) }], false, Math.min(cfg.maxTokens, PATCH_MAX_TOKENS)), () => {});
        } catch (err) {
          if (deadline.signal.aborted) return upstreamFailure(err, secrets, true);
        }
        if (fix?.stop_reason === 'refusal') return fail(422, DECLINED);
        if (fix && fix.stop_reason !== 'max_tokens') {
          const reply = readPatchReply(parseOutput(readText(fix)));
          const r = reply.kind === 'ops' ? applyPatch(raw as Record<string, unknown>, reply.ops) : reply.kind === 'lab' ? { ok: true as const, doc: reply.lab } : undefined;
          const fixed = r?.ok ? checkLab(r.doc) : undefined;
          if (fixed?.ok) return await success(fixed.spec);
          if (debug) console.log(`labgen: patch repair did not validate (${r && !r.ok ? r.error : (fixed && !fixed.ok ? fixed.errors.slice(0, 2).join(' | ') : reply.kind)})`);
        }
      }
      messages.push({ role: 'user', content: buildRepairMessage(lastErrors.slice(0, 20)) });
    }

    return fail(422, { error: 'invalid-spec', message: 'The lab did not pass the checks. Try rephrasing the request.', errors: lastErrors.slice(0, 20) });
  } catch (err) {
    console.error(redact(`labgen: internal error (${err instanceof Error ? err.name : 'unknown'})`, secrets));
    return fail(500, { error: 'upstream-error', message: 'The lab could not be written. Try again.' });
  } finally {
    close();
  }

  /** The textbook experiment for a request without a plan: one small structured call over the index. */
  async function choose(): Promise<PepEntry | undefined> {
    try {
      const msg = await callModel(params(pickSystemPrompt(library), [{ role: 'user', content: buildPickMessage(req.prompt) }], pickOutputSchema(library), Math.min(cfg.maxTokens, PATCH_MAX_TOKENS)), () => {});
      if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') return undefined;
      const entry = readPick(parseOutput(readText(msg)), library);
      if (debug) console.log(`labgen: textbook ${entry ? entry.id : 'none'}`);
      return entry;
    } catch (err) {
      if (debug) console.log(`labgen: textbook pick skipped (${err instanceof BudgetError ? 'over budget' : err instanceof Error ? err.name : 'unknown'})`);
      return undefined;
    }
  }
}

/** One planning turn: one call, with one repair round when the answer does not pass the checks. Ports are assigned here. */
async function runPlanJob(req: LabRequest, cfg: LabgenConfig, env: LabgenEnv, state: LabgenState, ctx: LabContext, emit: (ev: LabEvent) => void): Promise<LabResult> {
  const { secrets, deadline, safeEmit, takeCall, params, callModel, debug, close } = openSession(cfg, env, state, ctx, emit);
  const library = ctx.pep ?? PEP_LIBRARY;
  const system = planSystemPrompt(library);
  const schema = planOutputSchema(library.map((e) => e.id));
  try {
    safeEmit({ type: 'status', text: 'Thinking it through' });
    const messages: MessageParam[] = [{ role: 'user', content: buildPlanMessage(req.prompt, req.history ?? [], req.plan) }];
    let useFormat = true;
    let repaired = false;
    let errors: string[] = [];
    while (takeCall()) {
      let msg: BetaMessage;
      try {
        msg = await callModel(params(system, messages, useFormat ? schema : undefined, Math.min(cfg.maxTokens, PATCH_MAX_TOKENS)), () => {});
      } catch (err) {
        // A schema the API will not accept must not take the planner down: retry once without it.
        if (useFormat && err instanceof Anthropic.BadRequestError && !deadline.signal.aborted) {
          useFormat = false;
          continue;
        }
        return upstreamFailure(err, secrets, deadline.signal.aborted);
      }
      if (msg.stop_reason === 'refusal') return fail(422, DECLINED);
      const text = readText(msg);
      const raw = parseOutput(text);
      const checked = checkPlanTurn(raw);
      if (checked.ok) {
        const { reply } = checked;
        // The plan names a textbook experiment only if the library has it.
        const { textbook, ...rest } = checked.plan;
        const plan: Plan = findPepEntry(library, textbook) ? checked.plan : rest;
        return { status: 200, body: { reply, plan, ports: assignPorts(planBoard(plan), plan.parts) } };
      }
      errors = raw === undefined ? ['plan: the reply was not a JSON object'] : checked.errors;
      if (debug) console.log(`labgen: plan failed the checks (${errors.length}): ${errors.slice(0, 3).join(' | ')}`);
      if (repaired || msg.stop_reason === 'max_tokens') break;
      repaired = true;
      safeEmit({ type: 'status', text: 'Checking the plan' });
      messages.push({ role: 'assistant', content: text || '{}' }, { role: 'user', content: buildPlanRepairMessage(errors.slice(0, 20)) });
    }
    if (!errors.length) return fail(503, unavailable('daily-cap'));
    return fail(422, { error: 'invalid-plan', message: 'The plan did not pass the checks. Try rephrasing the request.', errors: errors.slice(0, 20) });
  } catch (err) {
    console.error(redact(`labgen: internal error (${err instanceof Error ? err.name : 'unknown'})`, secrets));
    return fail(500, { error: 'upstream-error', message: 'The plan could not be written. Try again.' });
  } finally {
    close();
  }
}

/** Run a request to completion without streaming. */
export async function handleCreateLab(body: unknown, env: LabgenEnv, ctx: LabContext = {}): Promise<LabResult> {
  const job = prepareCreateLab(body, env, ctx);
  if (!job.ok) return { status: job.status, body: job.body };
  return job.run();
}
