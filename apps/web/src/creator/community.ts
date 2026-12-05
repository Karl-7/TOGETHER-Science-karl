// Client for the shared community gallery (/api/labs). Labs and star counts live on the server; this device
// keeps an anonymous token so it stars each lab once, and a cache of the labs it has seen.
import { validateLabSpec, type LabSpec } from './spec';

export interface ServerLab {
  id: string;
  spec: LabSpec;
  author: string;
  stars: number;
  createdAt: number;
}

export class CommunityError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = 'CommunityError';
  }
}

const DEVICE_KEY = 'together-device';
let memoryDevice: string | undefined;

function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `d${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** This device's anonymous star token, created once and kept in localStorage. */
export function deviceId(): string {
  try {
    const have = localStorage.getItem(DEVICE_KEY);
    if (have && /^[A-Za-z0-9-]{8,64}$/.test(have)) return have;
    const id = randomId();
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return (memoryDevice ??= randomId());
  }
}

/** Labs fetched from the server this session, by id. */
const cache = new Map<string, ServerLab>();
export const cachedLab = (id: string): ServerLab | undefined => cache.get(id);

function parseLab(raw: unknown): ServerLab | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string') return null;
  const checked = validateLabSpec(r.spec);
  if (!checked.ok) return null;
  const lab: ServerLab = {
    id: r.id,
    spec: { ...checked.spec, id: r.id },
    author: typeof r.author === 'string' ? r.author : '',
    stars: Math.max(0, Number(r.stars) || 0),
    createdAt: Number(r.createdAt) || 0,
  };
  cache.set(lab.id, lab);
  return lab;
}

async function call(path: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new CommunityError('The community cannot be reached right now.');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* no JSON body */
  }
  if (!res.ok) {
    const msg = body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string' ? (body as { message: string }).message : '';
    throw new CommunityError(msg || `The community answered with an error (${res.status}).`, res.status);
  }
  return body;
}

export interface ListOptions {
  sort?: 'stars' | 'new';
  q?: string;
  topic?: string;
  cursor?: string;
}

export async function fetchLabs(opts: ListOptions = {}): Promise<{ labs: ServerLab[]; next: string | null }> {
  const p = new URLSearchParams();
  p.set('sort', opts.sort ?? 'stars');
  if (opts.q) p.set('q', opts.q);
  if (opts.topic) p.set('topic', opts.topic);
  if (opts.cursor) p.set('cursor', opts.cursor);
  const body = (await call(`/api/labs?${p}`)) as { labs?: unknown; next?: unknown } | null;
  const labs = Array.isArray(body?.labs) ? body!.labs.map(parseLab).filter((l): l is ServerLab => !!l) : [];
  return { labs, next: typeof body?.next === 'string' ? body.next : null };
}

/** Up to `pages` pages of labs, newest first. */
export async function fetchAllLabs(pages = 4): Promise<ServerLab[]> {
  const out: ServerLab[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < pages; i++) {
    const page = await fetchLabs({ sort: 'new', cursor });
    out.push(...page.labs);
    if (!page.next) break;
    cursor = page.next;
  }
  return out;
}

/** One lab, or null when the server does not have it. */
export async function fetchLab(id: string): Promise<ServerLab | null> {
  try {
    return parseLab(await call(`/api/labs?id=${encodeURIComponent(id)}`));
  } catch (e) {
    if (e instanceof CommunityError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  }
}

/** Publish a lab. Returns the id the server gave it. */
export async function publishLab(spec: LabSpec, author?: string): Promise<string> {
  const body = (await call('/api/labs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(author ? { spec, author } : { spec }),
  })) as { id?: unknown } | null;
  if (typeof body?.id !== 'string') throw new CommunityError('The community did not accept the lab.');
  cache.set(body.id, { id: body.id, spec: { ...spec, id: body.id }, author: author ?? '', stars: 0, createdAt: Date.now() });
  return body.id;
}

/** Star or unstar a community lab from this device. Returns the shared count. */
export async function starLab(id: string, on: boolean): Promise<number> {
  const body = (await call('/api/labs/star', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-device': deviceId() },
    body: JSON.stringify({ id, on }),
  })) as { stars?: unknown } | null;
  const stars = Math.max(0, Number(body?.stars) || 0);
  const c = cache.get(id);
  if (c) cache.set(id, { ...c, stars });
  return stars;
}
