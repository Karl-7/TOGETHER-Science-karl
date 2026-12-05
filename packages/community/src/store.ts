/**
 * Where community labs live. Two adapters share one interface: Upstash Redis over its REST API (the deploy),
 * and an in-memory store (local development and tests) that forgets everything on restart.
 *
 * Redis layout:
 *   lab:<id>          hash   spec (JSON), author, createdAt, stars
 *   labs:new          zset   id scored by createdAt
 *   labs:stars        zset   id scored by star count
 *   lab:<id>:devices  set    device tokens that starred the lab
 *   rl:<key>          string counter with an expiry, for rate limits
 */
import type { LabSpec } from '@together/labspec';

export interface StoredLab {
  id: string;
  spec: LabSpec;
  author: string;
  stars: number;
  createdAt: number;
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
  /** Star or unstar once per device. Returns the new count, or null when the lab does not exist. */
  star(id: string, device: string, on: boolean): Promise<number | null>;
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
  private readonly hits = new Map<string, { until: number; n: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async ids(sort: SortOrder, offset: number, count: number): Promise<string[]> {
    const all = [...this.labs.values()];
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
    return this.labs.size;
  }

  async put(lab: StoredLab): Promise<void> {
    this.labs.set(lab.id, { ...lab });
  }

  async star(id: string, device: string, on: boolean): Promise<number | null> {
    const lab = this.labs.get(id);
    if (!lab) return null;
    const set = this.devices.get(id) ?? new Set<string>();
    this.devices.set(id, set);
    if (on && !set.has(device)) {
      set.add(device);
      lab.stars++;
    } else if (!on && set.delete(device)) lab.stars = Math.max(0, lab.stars - 1);
    return lab.stars;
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
    const rows = await this.pipeline(ids.map((id) => ['HMGET', labKey(id), 'spec', 'author', 'createdAt', 'stars']));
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
    await this.pipeline([
      ['HSET', labKey(lab.id), 'spec', JSON.stringify(lab.spec), 'author', lab.author, 'createdAt', lab.createdAt, 'stars', lab.stars],
      ['ZADD', 'labs:new', lab.createdAt, lab.id],
      ['ZADD', 'labs:stars', lab.stars, lab.id],
    ]);
  }

  async star(id: string, device: string, on: boolean): Promise<number | null> {
    const [exists] = await this.pipeline([['EXISTS', labKey(id)]]);
    if (Number(exists) !== 1) return null;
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
    return { id, spec, author: typeof row[1] === 'string' ? row[1] : '', createdAt: Number(row[2]) || 0, stars: Math.max(0, Number(row[3]) || 0) };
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
