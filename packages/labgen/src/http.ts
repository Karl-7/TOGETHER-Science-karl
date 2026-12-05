/**
 * HTTP handler for /api/create-lab, written against the slice of the Node/Vercel request and response objects
 * it uses. The Vercel function in api/ and the local dev server serve it.
 *
 * GET  -> {available, reason?, model, search}
 * POST {prompt, refine?, plan?} builds a lab (following `plan`, an approved plan, when given);
 * POST {prompt, mode:'plan', plan?, history?} is one turn of the planning conversation: `prompt` is what the teacher
 * just said, `history` the conversation before it and `plan` the plan so far.
 * Either answers with an NDJSON stream (default) or, with ?stream=0, one JSON response.
 * Checks that need no network (method, content type, origin, body, kill switch, key, rate, daily budget) answer
 * with a plain JSON error and an HTTP status. Once the stream has started, the status is 200 and every line is
 * one event: {type:'status', text} | {type:'partial', spec} | {type:'done', spec, sources} (a lab) or {type:'done', reply, plan, ports}
 * (a planning turn) | {type:'error', error, message}.
 */
import { clientIp, first, originAllowed, type HttpRequest, type HttpResponse as BaseHttpResponse } from './request';
import { labgenStatus, prepareCreateLab, type LabContext, type LabEvent, type LabgenEnv, type LabResult } from './handler';

export type { HttpRequest } from './request';
export { clientIp, originAllowed } from './request';

/** The response, with the streaming calls the lab assistant uses when the platform has them. */
export interface HttpResponse extends BaseHttpResponse {
  write?(chunk: string): unknown;
  end?(chunk?: string): unknown;
  flushHeaders?(): void;
  on?(event: 'close', listener: () => void): unknown;
  writableEnded?: boolean;
}

const isJson = (contentType: string | undefined) => /^application\/json\s*(;|$)/i.test(contentType ?? '');

function allowedOrigins(env: LabgenEnv): string[] {
  return (env.LABGEN_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function wantsStream(req: HttpRequest, body: unknown): boolean {
  let q = first(req.query?.stream);
  if (q === undefined && req.url) {
    try {
      q = new URL(req.url, 'http://localhost').searchParams.get('stream') ?? undefined;
    } catch {
      /* ignore */
    }
  }
  if (q !== undefined) return !['0', 'false', 'no'].includes(q.toLowerCase());
  if (body && typeof body === 'object' && (body as Record<string, unknown>).stream === false) return false;
  return true;
}

/** `seams` injects the client, state or fetch in tests. */
export async function createLabHttpHandler(req: HttpRequest, res: HttpResponse, env: LabgenEnv = process.env, seams: Omit<LabContext, 'ip' | 'signal'> = {}): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    res.status(200).json(labgenStatus(env, seams.state));
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'method-not-allowed', message: 'Use POST.' });
    return;
  }
  if (!isJson(first(req.headers['content-type']))) {
    res.status(415).json({ error: 'unsupported-media-type', message: 'Send the request as application/json.' });
    return;
  }
  if (!originAllowed(req.headers, allowedOrigins(env))) {
    res.status(403).json({ error: 'forbidden-origin', message: 'Requests must come from this site.' });
    return;
  }
  let body: unknown;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    res.status(400).json({ error: 'invalid-request', message: 'The body must be JSON.' });
    return;
  }

  const stream = wantsStream(req, body) && typeof res.write === 'function' && typeof res.end === 'function';
  const abort = new AbortController();
  const job = prepareCreateLab(body, env, { ...seams, ip: clientIp(req.headers, req.socket?.remoteAddress), signal: abort.signal });
  if (!job.ok) {
    if (job.body.retryAfterS) res.setHeader('Retry-After', String(job.body.retryAfterS));
    res.status(job.status).json(job.body);
    return;
  }

  if (!stream) {
    const result = await job.run();
    res.status(result.status).json(result.body);
    return;
  }

  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.flushHeaders?.();
  let closed = false;
  res.on?.('close', () => {
    closed = true;
    if (!res.writableEnded) abort.abort();
  });
  const send = (line: unknown) => {
    if (!closed) res.write!(JSON.stringify(line) + '\n');
  };
  const result: LabResult = await job.run((ev: LabEvent) => send(ev));
  if ('error' in result.body) send({ type: 'error', ...result.body });
  else send({ type: 'done', ...result.body });
  if (!closed) res.end!();
}
