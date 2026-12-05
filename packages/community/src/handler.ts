/**
 * Community labs, transport-agnostic: list, read, publish and star. Every function resolves to {status, body}
 * and never throws; a storage failure answers 503 so the browser can keep the lab on the device.
 */
import { slugify, validateLabSpec, type LabSpec } from '@together/labspec';
import { storeFromEnv, type CommunityStore, type SortOrder, type StoredLab, type StoreEnv } from './store';

export const MAX_BODY_BYTES = 60 * 1024;
export const PAGE_SIZE = 24;
const SCAN_BATCH = 60;
const SCAN_LIMIT = 600;

export interface CommunityEnv extends StoreEnv {
  COMMUNITY_OFF?: string;
  COMMUNITY_PUBLISH_PER_HOUR?: string;
  COMMUNITY_STARS_PER_MIN?: string;
  COMMUNITY_MAX_LABS?: string;
  COMMUNITY_ALLOWED_ORIGINS?: string;
}

const num = (v: string | undefined, fallback: number) => {
  const n = v === undefined || v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const flag = (v: string | undefined) => ['1', 'true', 'yes', 'on'].includes((v ?? '').trim().toLowerCase());

export interface CommunityConfig {
  off: boolean;
  publishPerHour: number;
  starsPerMinute: number;
  maxLabs: number;
}

export function communityConfig(env: CommunityEnv): CommunityConfig {
  return {
    off: flag(env.COMMUNITY_OFF),
    publishPerHour: Math.max(1, Math.round(num(env.COMMUNITY_PUBLISH_PER_HOUR, 10))),
    starsPerMinute: Math.max(1, Math.round(num(env.COMMUNITY_STARS_PER_MIN, 60))),
    maxLabs: Math.max(0, Math.round(num(env.COMMUNITY_MAX_LABS, 5000))),
  };
}

// One store per server instance; the memory store is what keeps labs alive between requests locally.
let shared: { key: string; store: CommunityStore } | undefined;
export function defaultStore(env: CommunityEnv): CommunityStore {
  const key = `${env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL ?? ''}`;
  if (!shared || shared.key !== key) shared = { key, store: storeFromEnv(env) };
  return shared.store;
}

export type Result = { status: number; body: unknown; retryAfterS?: number };

const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}): Result => ({ status, body: { error, message, ...extra } });
const OFF = () => err(503, 'unavailable', 'The community is switched off for now.');
const STORE_DOWN = () => err(503, 'unavailable', 'The community cannot be reached right now.');

export interface PublicLab {
  id: string;
  spec: LabSpec;
  author: string;
  stars: number;
  createdAt: number;
}

const toPublic = (l: StoredLab): PublicLab => ({ id: l.id, spec: l.spec, author: l.author, stars: l.stars, createdAt: l.createdAt });

const ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

export interface ListQuery {
  sort?: string;
  q?: string;
  topic?: string;
  cursor?: string;
  id?: string;
  health?: string;
}

export async function handleGet(query: ListQuery, env: CommunityEnv, store: CommunityStore = defaultStore(env)): Promise<Result> {
  if (query.health !== undefined) {
    const cfg = communityConfig(env);
    return { status: 200, body: { store: store.kind, available: !cfg.off } };
  }
  if (communityConfig(env).off) return OFF();
  try {
    if (query.id !== undefined) {
      const id = query.id.trim().toLowerCase();
      if (!ID_RE.test(id)) return err(400, 'invalid-request', 'That lab id is not valid.');
      const lab = await store.get(id);
      return lab ? { status: 200, body: toPublic(lab) } : err(404, 'not-found', 'Lab not found.');
    }
    const sort: SortOrder = query.sort === 'new' ? 'new' : 'stars';
    const q = (query.q ?? '').trim().toLowerCase().slice(0, 100);
    const topic = (query.topic ?? '').trim().toLowerCase().slice(0, 30);
    let offset = Math.max(0, Math.floor(Number(query.cursor) || 0));
    const labs: PublicLab[] = [];
    const filtering = !!q || !!topic;
    let scanned = 0;
    let more = true;
    while (labs.length < PAGE_SIZE && more && scanned < SCAN_LIMIT) {
      const batch = filtering ? SCAN_BATCH : PAGE_SIZE - labs.length;
      const ids = await store.ids(sort, offset, batch);
      more = ids.length === batch;
      const rows = await store.getMany(ids);
      let used = 0;
      for (const id of ids) {
        used++;
        const lab = rows.find((r) => r.id === id);
        if (!lab) continue;
        if (topic && lab.spec.topic !== topic) continue;
        if (q && !`${lab.spec.title} ${lab.spec.summary} ${lab.spec.topic} ${lab.author}`.toLowerCase().includes(q)) continue;
        labs.push(toPublic(lab));
        if (labs.length >= PAGE_SIZE) break;
      }
      // Resume right after the last id looked at, so a page break never skips a lab.
      if (labs.length >= PAGE_SIZE && used < ids.length) more = true;
      offset += used;
      scanned += used;
    }
    return { status: 200, body: { labs, next: more ? String(offset) : null } };
  } catch {
    return STORE_DOWN();
  }
}

function randomSuffix(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-2);
}

function cleanAuthor(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

export async function handlePublish(body: unknown, ip: string, env: CommunityEnv, store: CommunityStore = defaultStore(env), now: () => number = Date.now): Promise<Result> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return err(400, 'invalid-request', 'The body must be a JSON object.');
  const cfg = communityConfig(env);
  if (cfg.off) return OFF();
  const b = body as Record<string, unknown>;
  const checked = validateLabSpec(b.spec);
  if (!checked.ok) return err(422, 'invalid-spec', 'The lab did not pass the checks.', { errors: checked.errors.slice(0, 20) });
  try {
    const hour = Math.floor(now() / 3_600_000);
    const hits = await store.hit(`pub:${ip}:${hour}`, 3600);
    if (hits > cfg.publishPerHour) {
      const retryAfterS = Math.max(1, Math.ceil(((hour + 1) * 3_600_000 - now()) / 1000));
      return { ...err(429, 'rate-limited', 'Too many labs published from here. Try again later.', { retryAfterS }), retryAfterS };
    }
    if ((await store.count()) >= cfg.maxLabs) return err(507, 'full', 'The community is full for now.');
    const base = (slugify(checked.spec.title) || slugify(checked.spec.id) || 'lab').slice(0, 50).replace(/-+$/, '');
    const id = `${base}-${randomSuffix()}`;
    const lab: StoredLab = { id, spec: { ...checked.spec, id }, author: cleanAuthor(b.author), stars: 0, createdAt: now() };
    await store.put(lab);
    return { status: 201, body: { id } };
  } catch {
    return STORE_DOWN();
  }
}

const DEVICE_RE = /^[A-Za-z0-9-]{8,64}$/;

export async function handleStar(body: unknown, device: string | undefined, ip: string, env: CommunityEnv, store: CommunityStore = defaultStore(env), now: () => number = Date.now): Promise<Result> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return err(400, 'invalid-request', 'The body must be a JSON object.');
  const cfg = communityConfig(env);
  if (cfg.off) return OFF();
  const b = body as Record<string, unknown>;
  const id = typeof b.id === 'string' ? b.id.trim().toLowerCase() : '';
  if (!ID_RE.test(id) || typeof b.on !== 'boolean') return err(400, 'invalid-request', 'Send {id, on}.');
  if (!device || !DEVICE_RE.test(device)) return err(400, 'invalid-request', 'Missing device token.');
  try {
    const minute = Math.floor(now() / 60_000);
    if ((await store.hit(`star:${ip}:${minute}`, 60)) > cfg.starsPerMinute) {
      const retryAfterS = Math.max(1, Math.ceil(((minute + 1) * 60_000 - now()) / 1000));
      return { ...err(429, 'rate-limited', 'Too many stars. Try again in a moment.', { retryAfterS }), retryAfterS };
    }
    const stars = await store.star(id, device, b.on);
    if (stars === null) return err(404, 'not-found', 'Lab not found.');
    return { status: 200, body: { id, stars, on: b.on } };
  } catch {
    return STORE_DOWN();
  }
}
