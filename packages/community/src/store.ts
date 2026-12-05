/**
 * Where community labs live. Two adapters share one interface: Upstash Redis over its REST API (the deploy),
 * and an in-memory store (local development and tests) that forgets everything on restart.
 *
 * Redis layout:
 *   lab:<id>            hash   spec (JSON), author, createdAt, stars, and when set: owner (SHA-256 of the
 *                              author's token), remixOf, updatedAt, reports, hidden
 *   labs:new            zset   id scored by createdAt (hidden labs are taken out)
 *   labs:stars          zset   id scored by star count (hidden labs are taken out)
 *   lab:<id>:devices    set    device tokens that starred the lab
 *   lab:<id>:reporters  set    device tokens that reported the lab
 *   shared:stars        hash   star count per shared key (featured:<id>, starter:<id>)
 *   shared:<key>:devices set   device tokens that starred that shared key
 *   rl:<key>            string counter with an expiry, for rate limits
 */
import type { LabSpec } from '@together/labspec';

export interface StoredLab {
  id: string;
  spec: LabSpec;
  author: string;
  stars: number;
  createdAt: number;
  /** SHA-256 (hex) of the token that lets the author edit or delete the lab. */
  ownerHash?: string;
  /** The lab this one was remixed from. */
  remixOf?: string;
  updatedAt?: number;
  reports?: number;
  /** Taken out of the lists after enough reports. */
  hidden?: boolean;
}

/** The fields an author's edit changes. */
export interface LabEdit {
  spec: LabSpec;
  author: string;
  updatedAt: number;
}

export type SortOrder = 'stars' | 'new';

export interface CommunityStore {
  readonly kind: 'memory' | 'redis';
  /** Ids in order, `offset` from the top, at most `count`. */
  ids(sort: SortOrder, offset: number, count: number): Promise<string[]>;
  /** The labs for these ids, in the same order; missing ones are skipped. */
  getMany(ids: string[]): Promise<StoredLab[]>;
  get(id: string): Promise<StoredLab | null>;
  count(): Promise<number>;
  put(lab: StoredLab): Promise<void>;
  /** Change a lab's spec and author, keeping its stars, reports and place in the lists. False when it is gone. */
  update(id: string, edit: LabEdit): Promise<boolean>;
  /** Delete a lab with its stars and reports. */
  remove(id: string): Promise<void>;
  /** Star or unstar once per device. Returns the new count, or null when the lab does not exist or is hidden. */
  star(id: string, device: string, on: boolean): Promise<number | null>;
  /** Report once per device. Hides the lab when the count reaches `hideAt`. Null when the lab does not exist. */
  report(id: string, device: string, hideAt: number): Promise<{ reports: number; hidden: boolean } | null>;
  /** Star or unstar a shared key (featured:<id>, starter:<id>) once per device. Returns the new count. */
  starShared(key: string, device: string, on: boolean): Promise<number>;
  /** Star counts for these shared keys, and which of them this device starred. */
  sharedStars(keys: string[], device?: string): Promise<{ stars: Record<string, number>; starred: string[] }>;
  /** Count one hit in a fixed window of `windowS` seconds. Returns the hits so far in this window. */
  hit(key: string, windowS: number): Promise<number>;
}

// ---------------------------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------------------------

export class MemoryStore implements CommunityStore {
  readonly kind = 'memory' as const;
  private readonly labs = new Map<string, StoredLab>();
  private readonly devices = new Map<string, Set<string>>();
  private readonly reporters = new Map<string, Set<string>>();
  private readonly shared = new Map<string, number>();
  private readonly sharedDevices = new Map<string, Set<string>>();
  private readonly hits = new Map<string, { until: number; n: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async ids(sort: SortOrder, offset: number, count: number): Promise<string[]> {
    const all = [...this.labs.values()].filter((l) => !l.hidden);
    all.sort((a, b) => (sort === 'stars' ? b.stars - a.stars || b.createdAt - a.createdAt : b.createdAt - a.createdAt));
    return all.slice(offset, offset + count).map((l) => l.id);
  }

  async getMany(ids: string[]): Promise<StoredLab[]> {
    return ids.map((id) => this.labs.get(id)).filter((l): l is StoredLab => !!l).map((l) => ({ ...l }));
  }

  async get(id: string): Promise<StoredLab | null> {
    const l = this.labs.get(id);
    return l ? { ...l } : null;
  }

  async count(): Promise<number> {
    let n = 0;
    for (const l of this.labs.values()) if (!l.hidden) n++;
    return n;
  }

  async put(lab: StoredLab): Promise<void> {
    this.labs.set(lab.id, { ...lab });
  }

  async update(id: string, edit: LabEdit): Promise<boolean> {
    const lab = this.labs.get(id);
    if (!lab) return false;
    Object.assign(lab, edit);
    return true;
  }

  async remove(id: string): Promise<void> {
    this.labs.delete(id);
    this.devices.delete(id);
    this.reporters.delete(id);
  }

  async star(id: string, device: string, on: boolean): Promise<number | null> {
    const lab = this.labs.get(id);
    if (!lab || lab.hidden) return null;
    lab.stars = toggle(this.devices, id, device, on, lab.stars);
    return lab.stars;
  }

  async report(id: string, device: string, hideAt: number): Promise<{ reports: number; hidden: boolean } | null> {
    const lab = this.labs.get(id);
    if (!lab) return null;
    lab.reports = toggle(this.reporters, id, device, true, lab.reports ?? 0);
    if (lab.reports >= hideAt) lab.hidden = true;
    return { reports: lab.reports, hidden: !!lab.hidden };
  }

  async starShared(key: string, device: string, on: boolean): Promise<number> {
    const n = toggle(this.sharedDevices, key, device, on, this.shared.get(key) ?? 0);
    this.shared.set(key, n);
    return n;
  }

  async sharedStars(keys: string[], device?: string): Promise<{ stars: Record<string, number>; starred: string[] }> {
    const stars: Record<string, number> = {};
    for (const k of keys) stars[k] = this.shared.get(k) ?? 0;
    return { stars, starred: device ? keys.filter((k) => this.sharedDevices.get(k)?.has(device)) : [] };
  }

  async hit(key: string, windowS: number): Promise<number> {
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.until <= t) {
      this.hits.set(key, { until: t + windowS * 1000, n: 1 });
      if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until <= t) this.hits.delete(k);
      return 1;
    }
    cur.n++;
    return cur.n;
  }
}

/** Add or remove a device from a per-key set; returns the count moved by one when the set changed. */
function toggle(sets: Map<string, Set<string>>, key: string, device: string, on: boolean, count: number): number {
  const set = sets.get(key) ?? new Set<string>();
  sets.set(key, set);
  if (on && !set.has(device)) {
    set.add(device);
    return count + 1;
  }
  if (!on && set.delete(device)) return Math.max(0, count - 1);
  return count;
}

// ---------------------------------------------------------------------------------------------
// Upstash Redis REST
// ---------------------------------------------------------------------------------------------

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

type Cmd = (string | number)[];

export class RedisError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedisError';
  }
}

const labKey = (id: string) => `lab:${id}`;
const devicesKey = (id: string) => `lab:${id}:devices`;
const reportersKey = (id: string) => `lab:${id}:reporters`;
const sharedDevicesKey = (key: string) => `shared:${key}:devices`;
const FIELDS = ['spec', 'author', 'createdAt', 'stars', 'owner', 'remixOf', 'updatedAt', 'reports', 'hidden'] as const;

export class RedisStore implements CommunityStore {
  readonly kind = 'redis' as const;

  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetchFn: FetchFn = globalThis.fetch as unknown as FetchFn,
  ) {}

  /** Run commands in one round trip through the REST pipeline endpoint. */
  async pipeline(cmds: Cmd[]): Promise<unknown[]> {
    if (cmds.length === 0) return [];
    const res = await this.fetchFn(`${this.url.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds.map((c) => c.map(String))),
    });
    if (!res.ok) throw new RedisError(`redis answered ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    if (!Array.isArray(out) || out.length !== cmds.length) throw new RedisError('redis answered an unexpected shape');
    return out.map((r) => {
      if (r && typeof r.error === 'string') throw new RedisError('redis command failed');
      return r?.result;
    });
  }

  async ids(sort: SortOrder, offset: number, count: number): Promise<string[]> {
    if (count <= 0) return [];
    const [r] = await this.pipeline([['ZRANGE', sort === 'stars' ? 'labs:stars' : 'labs:new', offset, offset + count - 1, 'REV']]);
    return Array.isArray(r) ? r.map(String) : [];
  }

  async getMany(ids: string[]): Promise<StoredLab[]> {
    const rows = await this.pipeline(ids.map((id) => ['HMGET', labKey(id), ...FIELDS]));
    const out: StoredLab[] = [];
    rows.forEach((row, i) => {
      const lab = parseRow(ids[i]!, row);
      if (lab) out.push(lab);
    });
    return out;
  }

  async get(id: string): Promise<StoredLab | null> {
    return (await this.getMany([id]))[0] ?? null;
  }

  async count(): Promise<number> {
    const [n] = await this.pipeline([['ZCARD', 'labs:new']]);
    return Number(n) || 0;
  }

  async put(lab: StoredLab): Promise<void> {
    const extra: (string | number)[] = [];
    if (lab.ownerHash) extra.push('owner', lab.ownerHash);
    if (lab.remixOf) extra.push('remixOf', lab.remixOf);
    if (lab.updatedAt) extra.push('updatedAt', lab.updatedAt);
    await this.pipeline([
      ['HSET', labKey(lab.id), 'spec', JSON.stringify(lab.spec), 'author', lab.author, 'createdAt', lab.createdAt, 'stars', lab.stars, ...extra],
      ['ZADD', 'labs:new', lab.createdAt, lab.id],
      ['ZADD', 'labs:stars', lab.stars, lab.id],
    ]);
  }

  async update(id: string, edit: LabEdit): Promise<boolean> {
    const [exists] = await this.pipeline([['EXISTS', labKey(id)]]);
    if (Number(exists) !== 1) return false;
    await this.pipeline([['HSET', labKey(id), 'spec', JSON.stringify(edit.spec), 'author', edit.author, 'updatedAt', edit.updatedAt]]);
    return true;
  }

  async remove(id: string): Promise<void> {
    await this.pipeline([
      ['DEL', labKey(id), devicesKey(id), reportersKey(id)],
      ['ZREM', 'labs:new', id],
      ['ZREM', 'labs:stars', id],
    ]);
  }

  async star(id: string, device: string, on: boolean): Promise<number | null> {
    const [row] = await this.pipeline([['HMGET', labKey(id), 'spec', 'hidden']]);
    if (!Array.isArray(row) || typeof row[0] !== 'string' || row[1] === '1') return null;
    const [changed] = await this.pipeline([[on ? 'SADD' : 'SREM', devicesKey(id), device]]);
    if (Number(changed) === 1) {
      const delta = on ? 1 : -1;
      const [stars] = await this.pipeline([
        ['HINCRBY', labKey(id), 'stars', delta],
        ['ZINCRBY', 'labs:stars', delta, id],
      ]);
      return Math.max(0, Number(stars) || 0);
    }
    const [stars] = await this.pipeline([['HGET', labKey(id), 'stars']]);
    return Math.max(0, Number(stars) || 0);
  }

  async report(id: string, device: string, hideAt: number): Promise<{ reports: number; hidden: boolean } | null> {
    const [exists] = await this.pipeline([['EXISTS', labKey(id)]]);
    if (Number(exists) !== 1) return null;
    const [changed] = await this.pipeline([['SADD', reportersKey(id), device]]);
    const [n, hiddenNow] = await this.pipeline(
      Number(changed) === 1 ? [['HINCRBY', labKey(id), 'reports', 1], ['HGET', labKey(id), 'hidden']] : [['HGET', labKey(id), 'reports'], ['HGET', labKey(id), 'hidden']],
    );
    const reports = Math.max(0, Number(n) || 0);
    let hidden = hiddenNow === '1';
    if (!hidden && reports >= hideAt) {
      await this.pipeline([
        ['HSET', labKey(id), 'hidden', '1'],
        ['ZREM', 'labs:new', id],
        ['ZREM', 'labs:stars', id],
      ]);
      hidden = true;
    }
    return { reports, hidden };
  }

  async starShared(key: string, device: string, on: boolean): Promise<number> {
    const [changed] = await this.pipeline([[on ? 'SADD' : 'SREM', sharedDevicesKey(key), device]]);
    const [n] = await this.pipeline([Number(changed) === 1 ? ['HINCRBY', 'shared:stars', key, on ? 1 : -1] : ['HGET', 'shared:stars', key]]);
    return Math.max(0, Number(n) || 0);
  }

  async sharedStars(keys: string[], device?: string): Promise<{ stars: Record<string, number>; starred: string[] }> {
    if (keys.length === 0) return { stars: {}, starred: [] };
    const [counts, ...mine] = await this.pipeline([
      ['HMGET', 'shared:stars', ...keys],
      ...(device ? keys.map((k): Cmd => ['SISMEMBER', sharedDevicesKey(k), device]) : []),
    ]);
    const stars: Record<string, number> = {};
    keys.forEach((k, i) => (stars[k] = Math.max(0, Number(Array.isArray(counts) ? counts[i] : 0) || 0)));
    return { stars, starred: device ? keys.filter((_, i) => Number(mine[i]) === 1) : [] };
  }

  async hit(key: string, windowS: number): Promise<number> {
    // SET NX starts the window with its expiry; INCR keeps that expiry.
    const [, n] = await this.pipeline([
      ['SET', `rl:${key}`, 0, 'EX', windowS, 'NX'],
      ['INCR', `rl:${key}`],
    ]);
    return Number(n) || 0;
  }
}

function parseRow(id: string, row: unknown): StoredLab | null {
  if (!Array.isArray(row) || typeof row[0] !== 'string') return null;
  try {
    const spec = JSON.parse(row[0]) as LabSpec;
    const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
    const lab: StoredLab = { id, spec, author: str(row[1]) ?? '', createdAt: Number(row[2]) || 0, stars: Math.max(0, Number(row[3]) || 0) };
    if (str(row[4])) lab.ownerHash = str(row[4]);
    if (str(row[5])) lab.remixOf = str(row[5]);
    if (Number(row[6]) > 0) lab.updatedAt = Number(row[6]);
    if (Number(row[7]) > 0) lab.reports = Number(row[7]);
    if (row[8] === '1') lab.hidden = true;
    return lab;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Choosing one
// ---------------------------------------------------------------------------------------------

export interface StoreEnv {
  KV_REST_API_URL?: string;
  KV_REST_API_TOKEN?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  [key: string]: string | undefined;
}

/** Redis when its REST URL and token are set (Vercel KV or Upstash names), otherwise memory. */
export function storeFromEnv(env: StoreEnv, fetchFn?: FetchFn): CommunityStore {
  const url = (env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL ?? '').trim();
  const token = (env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN ?? '').trim();
  if (url && token) return new RedisStore(url, token, fetchFn);
  return new MemoryStore();
}
