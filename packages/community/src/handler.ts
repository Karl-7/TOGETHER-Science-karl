/**
 * Community labs, transport-agnostic: list, read, publish, edit, delete, star and report. Every function resolves
 * to {status, body} and never throws; a storage failure answers 503 so the browser can keep the lab on the device.
 */
import { slugify, validateLabSpec, type LabSpec } from '@together/labspec';
import { isFeaturedId, isSharedKey, parseSharedKey, sharedKeys } from './catalog';
import { cleanAuthor, cleanSpec, parseDenylist, publicText, textAllowed, type ContentFilter } from './moderation';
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
  COMMUNITY_EDITS_PER_HOUR?: string;
  COMMUNITY_REPORTS_PER_HOUR?: string;
  COMMUNITY_HIDE_AT?: string;
  COMMUNITY_DENYLIST?: string;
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
  editsPerHour: number;
  reportsPerHour: number;
  hideAt: number;
  denylist: string[];
}

export function communityConfig(env: CommunityEnv): CommunityConfig {
  return {
    off: flag(env.COMMUNITY_OFF),
    publishPerHour: Math.max(1, Math.round(num(env.COMMUNITY_PUBLISH_PER_HOUR, 10))),
    starsPerMinute: Math.max(1, Math.round(num(env.COMMUNITY_STARS_PER_MIN, 60))),
    maxLabs: Math.max(0, Math.round(num(env.COMMUNITY_MAX_LABS, 5000))),
    editsPerHour: Math.max(1, Math.round(num(env.COMMUNITY_EDITS_PER_HOUR, 30))),
    reportsPerHour: Math.max(1, Math.round(num(env.COMMUNITY_REPORTS_PER_HOUR, 20))),
    hideAt: Math.max(1, Math.round(num(env.COMMUNITY_HIDE_AT, 3))),
    denylist: parseDenylist(env.COMMUNITY_DENYLIST),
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

const NOT_OWNER = () => err(403, 'forbidden', 'Only the device that published this lab can change it.');
const REJECTED = () => err(422, 'rejected-content', 'The lab has words the community does not accept.');

export interface PublicLab {
  id: string;
  spec: LabSpec;
  author: string;
  stars: number;
  createdAt: number;
  /** The lab this one was remixed from: a community lab id or a featured lab id. */
  remixOf?: string;
  updatedAt?: number;
}

const toPublic = (l: StoredLab): PublicLab => ({
  id: l.id,
  spec: l.spec,
  author: l.author,
  stars: l.stars,
  createdAt: l.createdAt,
  ...(l.remixOf ? { remixOf: l.remixOf } : {}),
  ...(l.updatedAt ? { updatedAt: l.updatedAt } : {}),
});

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
      return lab && !lab.hidden ? { status: 200, body: toPublic(lab) } : err(404, 'not-found', 'Lab not found.');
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
        if (!lab || lab.hidden) continue;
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

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A fresh owner token: 24 random bytes, base64url. Only its hash is stored. */
export function newOwnerToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return b64url(bytes);
}

export async function hashToken(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/;

/** Constant-time check of a token against the stored hash. Labs published without a token have no owner. */
async function ownsLab(lab: StoredLab, token: string): Promise<boolean> {
  if (!lab.ownerHash) return false;
  const h = await hashToken(token);
  if (h.length !== lab.ownerHash.length) return false;
  let diff = 0;
  for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ lab.ownerHash.charCodeAt(i);
  return diff === 0;
}

/** Count one hit in an hourly window; a Result when over the limit. */
async function overHourly(store: CommunityStore, key: string, limit: number, now: () => number, message: string): Promise<Result | null> {
  const hour = Math.floor(now() / 3_600_000);
  if ((await store.hit(`${key}:${hour}`, 3600)) <= limit) return null;
  const retryAfterS = Math.max(1, Math.ceil(((hour + 1) * 3_600_000 - now()) / 1000));
  return { ...err(429, 'rate-limited', message, { retryAfterS }), retryAfterS };
}

/** Validate, clean and check a spec and author for publishing or editing. */
function checkLab(spec: unknown, author: unknown, denylist: string[], filter?: ContentFilter): { ok: true; spec: LabSpec; author: string } | { ok: false; result: Result } {
  const checked = validateLabSpec(spec);
  if (!checked.ok) return { ok: false, result: err(422, 'invalid-spec', 'The lab did not pass the checks.', { errors: checked.errors.slice(0, 20) }) };
  const clean = cleanSpec(checked.spec);
  if (!clean) return { ok: false, result: err(422, 'invalid-spec', 'The lab did not pass the checks.', { errors: ['title or summary: missing'] }) };
  const name = cleanAuthor(author);
  if (!textAllowed(publicText(clean, name), denylist, filter)) return { ok: false, result: REJECTED() };
  return { ok: true, spec: clean, author: name };
}

/** A remix source worth keeping: a featured lab, or a community lab that is still listed. */
async function remixSource(v: unknown, store: CommunityStore): Promise<string | undefined> {
  if (typeof v !== 'string') return undefined;
  const id = v.trim().toLowerCase().replace(/^featured:/, '');
  if (!ID_RE.test(id)) return undefined;
  if (isFeaturedId(id)) return id;
  const lab = await store.get(id);
  return lab && !lab.hidden ? id : undefined;
}

/** POST /api/labs {spec, author?, remixOf?} -> 201 {id, token}. Keep the token: it is the only way to edit or delete. */
export async function handlePublish(
  body: unknown,
  ip: string,
  env: CommunityEnv,
  store: CommunityStore = defaultStore(env),
  now: () => number = Date.now,
  filter?: ContentFilter,
): Promise<Result> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return err(400, 'invalid-request', 'The body must be a JSON object.');
  const cfg = communityConfig(env);
  if (cfg.off) return OFF();
  const b = body as Record<string, unknown>;
  const checked = checkLab(b.spec, b.author, cfg.denylist, filter);
  if (!checked.ok) return checked.result;
  try {
    const limited = await overHourly(store, `pub:${ip}`, cfg.publishPerHour, now, 'Too many labs published from here. Try again later.');
    if (limited) return limited;
    if ((await store.count()) >= cfg.maxLabs) return err(507, 'full', 'The community is full for now.');
    const base = (slugify(checked.spec.title) || slugify(checked.spec.id) || 'lab').slice(0, 50).replace(/-+$/, '');
    const id = `${base}-${randomSuffix()}`;
    const token = newOwnerToken();
    const lab: StoredLab = { id, spec: { ...checked.spec, id }, author: checked.author, stars: 0, createdAt: now(), ownerHash: await hashToken(token) };
    const remixOf = await remixSource(b.remixOf, store);
    if (remixOf) lab.remixOf = remixOf;
    await store.put(lab);
    return { status: 201, body: { id, token, ...(remixOf ? { remixOf } : {}) } };
  } catch {
    return STORE_DOWN();
  }
}

function labIdOf(v: string | undefined): string | null {
  const id = (v ?? '').trim().toLowerCase();
  return ID_RE.test(id) ? id : null;
}

/** PUT /api/labs?id=X {spec, author?} with x-owner-token -> {id, updatedAt}. Stars, reports and remix source stay. */
export async function handleUpdate(
  idParam: string | undefined,
  body: unknown,
  token: string | undefined,
  ip: string,
  env: CommunityEnv,
  store: CommunityStore = defaultStore(env),
  now: () => number = Date.now,
  filter?: ContentFilter,
): Promise<Result> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return err(400, 'invalid-request', 'The body must be a JSON object.');
  const cfg = communityConfig(env);
  if (cfg.off) return OFF();
  const id = labIdOf(idParam);
  if (!id) return err(400, 'invalid-request', 'That lab id is not valid.');
  if (!token || !TOKEN_RE.test(token)) return err(401, 'unauthorized', 'Only the device that published this lab can change it.');
  const b = body as Record<string, unknown>;
  try {
    const limited = await overHourly(store, `edit:${ip}`, cfg.editsPerHour, now, 'Too many changes from here. Try again later.');
    if (limited) return limited;
    const lab = await store.get(id);
    if (!lab) return err(404, 'not-found', 'Lab not found.');
    if (!(await ownsLab(lab, token))) return NOT_OWNER();
    const checked = checkLab(b.spec, b.author === undefined ? lab.author : b.author, cfg.denylist, filter);
    if (!checked.ok) return checked.result;
    const updatedAt = now();
    if (!(await store.update(id, { spec: { ...checked.spec, id }, author: checked.author, updatedAt }))) return err(404, 'not-found', 'Lab not found.');
    return { status: 200, body: { id, updatedAt } };
  } catch {
    return STORE_DOWN();
  }
}

/** DELETE /api/labs?id=X with x-owner-token -> {id, deleted: true}. */
export async function handleDelete(
  idParam: string | undefined,
  token: string | undefined,
  ip: string,
  env: CommunityEnv,
  store: CommunityStore = defaultStore(env),
  now: () => number = Date.now,
): Promise<Result> {
  const cfg = communityConfig(env);
  if (cfg.off) return OFF();
  const id = labIdOf(idParam);
  if (!id) return err(400, 'invalid-request', 'That lab id is not valid.');
  if (!token || !TOKEN_RE.test(token)) return err(401, 'unauthorized', 'Only the device that published this lab can change it.');
  try {
    const limited = await overHourly(store, `edit:${ip}`, cfg.editsPerHour, now, 'Too many changes from here. Try again later.');
    if (limited) return limited;
    const lab = await store.get(id);
    if (!lab) return err(404, 'not-found', 'Lab not found.');
    if (!(await ownsLab(lab, token))) return NOT_OWNER();
    await store.remove(id);
    return { status: 200, body: { id, deleted: true } };
  } catch {
    return STORE_DOWN();
  }
}

const DEVICE_RE = /^[A-Za-z0-9-]{8,64}$/;

/**
 * POST /api/labs/star {id, on} -> {id, stars, on}. `id` is a community lab id, or a shared key for a lab or
 * experience that ships with the app: `featured:<lab id>` or `starter:<experience id>`.
 */
export async function handleStar(body: unknown, device: string | undefined, ip: string, env: CommunityEnv, store: CommunityStore = defaultStore(env), now: () => number = Date.now): Promise<Result> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return err(400, 'invalid-request', 'The body must be a JSON object.');
  const cfg = communityConfig(env);
  if (cfg.off) return OFF();
  const b = body as Record<string, unknown>;
  const id = typeof b.id === 'string' ? b.id.trim().toLowerCase() : '';
  const shared = parseSharedKey(id);
  if ((!ID_RE.test(id) && !shared) || typeof b.on !== 'boolean') return err(400, 'invalid-request', 'Send {id, on}.');
  if (!device || !DEVICE_RE.test(device)) return err(400, 'invalid-request', 'Missing device token.');
  try {
    const minute = Math.floor(now() / 60_000);
    if ((await store.hit(`star:${ip}:${minute}`, 60)) > cfg.starsPerMinute) {
      const retryAfterS = Math.max(1, Math.ceil(((minute + 1) * 60_000 - now()) / 1000));
      return { ...err(429, 'rate-limited', 'Too many stars. Try again in a moment.', { retryAfterS }), retryAfterS };
    }
    if (shared) {
      if (!isSharedKey(id)) return err(404, 'not-found', 'Lab not found.');
      return { status: 200, body: { id, stars: await store.starShared(id, device, b.on), on: b.on } };
    }
    const stars = await store.star(id, device, b.on);
    if (stars === null) return err(404, 'not-found', 'Lab not found.');
    return { status: 200, body: { id, stars, on: b.on } };
  } catch {
    return STORE_DOWN();
  }
}

/** GET /api/labs/star -> {stars: {<shared key>: n}, starred: [<shared keys this device starred>]}. */
export async function handleSharedStars(device: string | undefined, env: CommunityEnv, store: CommunityStore = defaultStore(env)): Promise<Result> {
  if (communityConfig(env).off) return OFF();
  try {
    return { status: 200, body: await store.sharedStars(sharedKeys(), device && DEVICE_RE.test(device) ? device : undefined) };
  } catch {
    return STORE_DOWN();
  }
}

/** POST /api/labs/report {id} with x-device -> {id, reported: true}. Each device counts once; enough reports hide the lab. */
export async function handleReport(body: unknown, device: string | undefined, ip: string, env: CommunityEnv, store: CommunityStore = defaultStore(env), now: () => number = Date.now): Promise<Result> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return err(400, 'invalid-request', 'The body must be a JSON object.');
  const cfg = communityConfig(env);
  if (cfg.off) return OFF();
  const id = labIdOf(typeof (body as { id?: unknown }).id === 'string' ? (body as { id: string }).id : undefined);
  if (!id) return err(400, 'invalid-request', 'Send {id}.');
  if (!device || !DEVICE_RE.test(device)) return err(400, 'invalid-request', 'Missing device token.');
  try {
    const limited = await overHourly(store, `report:${ip}`, cfg.reportsPerHour, now, 'Too many reports from here. Try again later.');
    if (limited) return limited;
    const r = await store.report(id, device, cfg.hideAt);
    if (!r) return err(404, 'not-found', 'Lab not found.');
    return { status: 200, body: { id, reported: true } };
  } catch {
    return STORE_DOWN();
  }
}
