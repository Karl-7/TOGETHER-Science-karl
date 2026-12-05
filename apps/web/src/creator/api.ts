// Client for POST /api/create-lab. The answer streams as one JSON event per line (NDJSON or SSE `data:` lines):
// status text, partial specs while the lab is written, then the finished spec and its sources. In plan mode the
// finished event carries the assistant's reply and the plan so far instead, checked here with the server's own rules.
import { checkPlanTurn, type ChatLine, type Plan } from '@together/labgen/plan';
import { sanitizePartialLabSpec, validateLabSpec, type LabSpec } from './spec';
import type { LabSource } from './store';

export type CreateEvent =
  | { type: 'status'; text: string }
  | { type: 'partial'; spec: unknown }
  | { type: 'done'; spec?: unknown; sources?: LabSource[]; plan?: unknown; reply?: unknown }
  | { type: 'error'; error: string; message?: string };

export type FailureKind = 'unavailable' | 'error' | 'invalid';

export class CreateLabError extends Error {
  constructor(
    public kind: FailureKind,
    message: string,
    public details: string[] = [],
  ) {
    super(message);
    this.name = 'CreateLabError';
  }
}

export interface CreateRequest {
  prompt: string;
  refine?: LabSpec;
  /** The approved plan a new lab follows. */
  plan?: Plan;
}

export interface PlanRequest {
  /** What the teacher just said. */
  prompt: string;
  /** The conversation before it. */
  history?: ChatLine[];
  /** The plan so far. */
  plan?: Plan;
}

/** The assistant's answer to one turn: what it says and the plan so far. */
export interface PlanTurn {
  reply: string;
  plan: Plan;
}

export interface CreateHandlers {
  signal?: AbortSignal;
  onStatus?: (text: string) => void;
  onPartial?: (spec: LabSpec) => void;
  fetchImpl?: typeof fetch;
}

export interface CreateResult {
  spec: LabSpec;
  sources: LabSource[];
}

/** Parse one line of the stream into an event, or null for blank lines, comments and non-JSON. */
export function parseEventLine(line: string): CreateEvent | null {
  let s = line.trim();
  if (!s || s.startsWith(':') || s.startsWith('event:') || s.startsWith('id:') || s.startsWith('retry:')) return null;
  if (s.startsWith('data:')) s = s.slice(5).trim();
  if (!s || s === '[DONE]') return null;
  try {
    const v = JSON.parse(s) as CreateEvent;
    return v && typeof v === 'object' && typeof (v as { type?: unknown }).type === 'string' ? v : null;
  } catch {
    return null;
  }
}

const cleanSources = (x: unknown): LabSource[] =>
  Array.isArray(x)
    ? x
        .filter((s): s is LabSource => !!s && typeof s === 'object' && typeof (s as LabSource).url === 'string')
        .map((s) => ({ title: typeof s.title === 'string' && s.title ? s.title : s.url, url: s.url }))
        .filter((s) => /^https?:\/\//.test(s.url))
        .slice(0, 8)
    : [];

function finish(spec: unknown, sources: unknown): CreateResult {
  const r = validateLabSpec(spec);
  if (!r.ok) throw new CreateLabError('invalid', 'The lab that came back did not pass the checks.', r.errors.slice(0, 6));
  return { spec: r.spec, sources: cleanSources(sources) };
}

/** A server message, else its error code. */
const errorText = (b: { error?: unknown; message?: unknown }) => (typeof b.message === 'string' && b.message ? b.message : typeof b.error === 'string' ? b.error : '');

/** POST to the lab builder and read its answer until `finish` accepts the result. Throws CreateLabError. */
async function post<T>(body: object, h: CreateHandlers, finish: (done: Extract<CreateEvent, { type: 'done' }>) => T): Promise<T> {
  const doFetch = h.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch('/api/create-lab', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/x-ndjson, text/event-stream, application/json' },
      body: JSON.stringify(body),
      signal: h.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new CreateLabError('unavailable', 'The lab builder cannot be reached right now.');
  }

  if (!res.ok) {
    let msg = '';
    try {
      msg = errorText((await res.json()) as { error?: unknown; message?: unknown });
    } catch {
      /* no JSON body */
    }
    if (res.status === 503 || res.status === 404 || res.status === 502 || res.status === 504) {
      throw new CreateLabError('unavailable', msg || 'The lab builder is not available right now.');
    }
    throw new CreateLabError('error', msg || `The lab builder answered with an error (${res.status}).`);
  }

  const type = res.headers.get('content-type') ?? '';
  if (type.includes('application/json') || !res.body) {
    const json = (await res.json()) as { spec?: unknown; sources?: LabSource[]; plan?: unknown; error?: unknown; message?: unknown };
    if (typeof json.error === 'string') throw new CreateLabError('error', errorText(json));
    return finish({ type: 'done', ...json });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let result: { value: T } | null = null;
  const handle = (ev: CreateEvent | null) => {
    if (!ev) return;
    if (ev.type === 'status' && typeof ev.text === 'string') h.onStatus?.(ev.text);
    else if (ev.type === 'partial') {
      const p = sanitizePartialLabSpec(ev.spec);
      if (p) h.onPartial?.(p);
    } else if (ev.type === 'done') result = { value: finish(ev) };
    else if (ev.type === 'error') throw new CreateLabError('error', errorText(ev) || 'Something went wrong.');
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      handle(parseEventLine(line));
      if (result) break;
    }
    if (result || done) break;
  }
  if (!result && buf.trim()) handle(parseEventLine(buf));
  try {
    void reader.cancel();
  } catch {
    /* already closed */
  }
  if (!result) throw new CreateLabError('error', 'The answer ended before it was finished.');
  return (result as { value: T }).value;
}

/** Ask for a new lab (following an approved `plan`, if given), or for a change to `refine`. Resolves with a validated spec. */
export function createLab(req: CreateRequest, h: CreateHandlers = {}): Promise<CreateResult> {
  const body = req.refine ? { prompt: req.prompt, refine: req.refine } : req.plan ? { prompt: req.prompt, plan: req.plan } : { prompt: req.prompt };
  return post(body, h, (ev) => finish(ev.spec, ev.sources));
}

/** One turn of the planning conversation. Resolves with a checked reply and plan. */
export async function requestPlan(req: PlanRequest, h: CreateHandlers = {}): Promise<PlanTurn> {
  const body = { prompt: req.prompt, mode: 'plan', ...(req.history?.length ? { history: req.history } : {}), ...(req.plan ? { plan: req.plan } : {}) };
  try {
    return await post(body, h, (ev) => {
      const plan = ev.plan && typeof ev.plan === 'object' ? ev.plan : {};
      const r = checkPlanTurn({ ...plan, reply: ev.reply });
      if (!r.ok) throw new CreateLabError('invalid', 'The plan that came back did not pass the checks.', r.errors.slice(0, 6));
      return { reply: r.reply, plan: r.plan };
    });
  } catch (e) {
    // There is no plan without the server: say so plainly rather than make one up.
    if (e instanceof CreateLabError && e.kind === 'unavailable') throw new CreateLabError('unavailable', `Planning a lab needs the lab assistant on the server. ${e.message}`);
    throw e;
  }
}
