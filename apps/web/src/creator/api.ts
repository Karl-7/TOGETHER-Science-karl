// Client for POST /api/create-lab. The answer streams as one JSON event per line (NDJSON or SSE `data:` lines):
// status text, partial specs while the lab is written, then the finished spec and its sources.
import { sanitizePartialLabSpec, validateLabSpec, type LabSpec } from './spec';
import type { LabSource } from './store';

export type CreateEvent =
  | { type: 'status'; text: string }
  | { type: 'partial'; spec: unknown }
  | { type: 'done'; spec: unknown; sources?: LabSource[] }
  | { type: 'error'; error: string };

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

/** Ask for a new lab, or for a change to `refine`. Resolves with a validated spec; throws CreateLabError. */
export async function createLab(req: CreateRequest, h: CreateHandlers = {}): Promise<CreateResult> {
  const doFetch = h.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch('/api/create-lab', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/x-ndjson, text/event-stream, application/json' },
      body: JSON.stringify(req.refine ? { prompt: req.prompt, refine: req.refine } : { prompt: req.prompt }),
      signal: h.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new CreateLabError('unavailable', 'The lab builder cannot be reached right now.');
  }

  if (!res.ok) {
    let msg = '';
    try {
      const body = (await res.json()) as { error?: unknown };
      if (typeof body.error === 'string') msg = body.error;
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
    const body = (await res.json()) as { spec?: unknown; sources?: unknown; error?: unknown };
    if (typeof body.error === 'string') throw new CreateLabError('error', body.error);
    return finish(body.spec, body.sources);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let result: CreateResult | null = null;
  const handle = (ev: CreateEvent | null) => {
    if (!ev) return;
    if (ev.type === 'status' && typeof ev.text === 'string') h.onStatus?.(ev.text);
    else if (ev.type === 'partial') {
      const p = sanitizePartialLabSpec(ev.spec);
      if (p) h.onPartial?.(p);
    } else if (ev.type === 'done') result = finish(ev.spec, ev.sources);
    else if (ev.type === 'error') throw new CreateLabError('error', typeof ev.error === 'string' ? ev.error : 'Something went wrong.');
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
  if (!result) throw new CreateLabError('error', 'The answer ended before the lab was finished.');
  return result;
}
