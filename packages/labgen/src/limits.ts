/** Per-IP rate limits and a global daily call budget, kept in memory per server instance. */

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly perMinute: number,
    private readonly perDay: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Record a hit for `key` if allowed. Returns seconds to wait when the limit is reached, otherwise 0. */
  take(key: string): number {
    const t = this.now();
    const dayAgo = t - 86_400_000;
    const list = (this.hits.get(key) ?? []).filter((h) => h > dayAgo);
    const lastMinute = list.filter((h) => h > t - 60_000);
    if (lastMinute.length >= this.perMinute) {
      this.hits.set(key, list);
      return Math.max(1, Math.ceil((lastMinute[0]! + 60_000 - t) / 1000));
    }
    if (list.length >= this.perDay) {
      this.hits.set(key, list);
      return Math.max(1, Math.ceil((list[0]! + 86_400_000 - t) / 1000));
    }
    list.push(t);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) {
      for (const [k, v] of this.hits) if (!v.some((h) => h > dayAgo)) this.hits.delete(k);
    }
    return 0;
  }
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Counts model calls per UTC day against a cap. */
export class DailyCounter {
  private day = '';
  private used = 0;

  constructor(private readonly now: () => number = Date.now) {}

  private roll(): void {
    const today = utcDay(this.now());
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
    }
  }

  /** Take one call if under `cap`. */
  take(cap: number): boolean {
    this.roll();
    if (this.used >= cap) return false;
    this.used++;
    return true;
  }

  usedToday(): number {
    this.roll();
    return this.used;
  }
}
