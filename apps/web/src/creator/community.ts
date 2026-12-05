// Client for the shared community gallery (/api/labs). Labs and star counts live on the server; this device
// keeps an anonymous token so it stars each lab once, the owner token of every lab it published (needed to edit
// or delete it), and a cache of the labs it has seen.
import { validateLabSpec, type LabSpec } from './spec';

export interface ServerLab {
  id: string;
  spec: LabSpec;
  author: string;
  stars: number;
  createdAt: number;
  /** The lab this one was remixed from: a community lab id or a featured lab id. */
  remixOf?: string;
  /** When the author last edited it. */
  updatedAt?: number;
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

// Owner tokens of the labs this device published, by lab id. The server keeps only a hash of each.
const OWNER_KEY = 'together-owner-tokens';
let memoryOwners: Record<string, string> = {};

function readOwners(): Record<string, string> {
  try {
    const raw = localStorage.getItem(OWNER_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return { ...memoryOwners };
  }
}

function writeOwners(owners: Record<string, string>): void {
  memoryOwners = { ...owners };
  try {
    localStorage.setItem(OWNER_KEY, JSON.stringify(owners));
  } catch {
    /* kept in memory for this session */
  }
}

const ownerToken = (id: string): string | undefined => readOwners()[id];

/** True when this device published the lab and so can edit or delete it. */
export const canEditLab = (id: string): boolean => !!ownerToken(id);

/** Ids of the community labs this device can edit or delete. */
export const ownedLabIds = (): string[] => Object.keys(readOwners());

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
  if (typeof r.remixOf === 'string' && r.remixOf) lab.remixOf = r.remixOf;
  if (Number(r.updatedAt) > 0) lab.updatedAt = Number(r.updatedAt);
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

/**
 * Publish a lab. Returns the id the server gave it. Pass `remixOf` (a community or featured lab id) when the lab
 * started as a copy of another one. The owner token comes back with the id and is kept on this device.
 */
export async function publishLab(spec: LabSpec, author?: string, remixOf?: string): Promise<string> {
  const body = (await call('/api/labs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ spec, ...(author ? { author } : {}), ...(remixOf ? { remixOf } : {}) }),
  })) as { id?: unknown; token?: unknown; remixOf?: unknown } | null;
  if (typeof body?.id !== 'string') throw new CommunityError('The community did not accept the lab.');
  if (typeof body.token === 'string') writeOwners({ ...readOwners(), [body.id]: body.token });
  const lab: ServerLab = { id: body.id, spec: { ...spec, id: body.id }, author: author ?? '', stars: 0, createdAt: Date.now() };
  if (typeof body.remixOf === 'string') lab.remixOf = body.remixOf;
  cache.set(body.id, lab);
  return body.id;
}

const NOT_YOURS = 'This lab was published from another device, so it can only be changed there.';

/** Replace a lab this device published. Stars and the remix source stay. Leave `author` out to keep the name. */
export async function updateLab(id: string, spec: LabSpec, author?: string): Promise<void> {
  const token = ownerToken(id);
  if (!token) throw new CommunityError(NOT_YOURS, 403);
  const body = (await call(`/api/labs?id=${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'x-owner-token': token },
    body: JSON.stringify(author === undefined ? { spec } : { spec, author }),
  })) as { updatedAt?: unknown } | null;
  const c = cache.get(id);
  if (c) cache.set(id, { ...c, spec: { ...spec, id }, author: author ?? c.author, updatedAt: Number(body?.updatedAt) || Date.now() });
}

/** Delete a lab this device published. A lab that is already gone counts as deleted. */
export async function deleteLab(id: string): Promise<void> {
  const token = ownerToken(id);
  if (!token) throw new CommunityError(NOT_YOURS, 403);
  try {
    await call(`/api/labs?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'x-owner-token': token } });
  } catch (e) {
    if (!(e instanceof CommunityError && e.status === 404)) throw e;
  }
  const owners = readOwners();
  delete owners[id];
  writeOwners(owners);
  cache.delete(id);
}

/** Report a lab as unsuitable, once per device. Enough reports take it out of the gallery. */
export async function reportLab(id: string): Promise<void> {
  await call('/api/labs/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-device': deviceId() },
    body: JSON.stringify({ id }),
  });
}

export type SharedKind = 'featured' | 'starter';

/**
 * The id that stars a featured lab or starter-pack experience on the server, shared by every device:
 * `featured:<lab id>` or `starter:<experience id>`. An id that already has the prefix is returned as is.
 */
export function sharedStarKey(kind: SharedKind, id: string): string {
  return id.startsWith(`${kind}:`) ? id : `${kind}:${id}`;
}

/** True for a featured or starter-pack key made by sharedStarKey. */
export const isSharedStarKey = (id: string): boolean => /^(featured|starter):/.test(id);

/** Shared star counts for every featured lab and starter-pack experience, and which ones this device starred. */
export async function fetchSharedStars(): Promise<{ stars: Record<string, number>; starred: string[] }> {
  const body = (await call('/api/labs/star', { headers: { 'x-device': deviceId() } })) as { stars?: unknown; starred?: unknown } | null;
  const stars: Record<string, number> = {};
  if (body?.stars && typeof body.stars === 'object') {
    for (const [k, v] of Object.entries(body.stars)) stars[k] = Math.max(0, Number(v) || 0);
  }
  const starred = Array.isArray(body?.starred) ? body.starred.filter((k): k is string => typeof k === 'string') : [];
  return { stars, starred };
}

/**
 * Star or unstar from this device. Returns the shared count. `id` is a community lab id, or a featured or
 * starter-pack key from sharedStarKey.
 */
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
