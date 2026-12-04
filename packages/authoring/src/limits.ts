/**
 * Spend cap and per-IP rate limits, kept in memory per server instance.
 * The cap is a ceiling, not an invoice: each call reserves its worst case before it starts and settles to the
 * actual usage afterwards, so concurrent requests cannot overshoot it.
 */

/** USD per million tokens. Unknown models are priced at the most expensive tier so the cap stays safe. */
const PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  'claude-fable-5-2': { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.2 },
};
const FALLBACK_PRICE = { input: 10, output: 50, cacheWrite: 12.5, cacheRead: 1 };

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export function priceOf(model: string) {
  return PRICES[model] ?? FALLBACK_PRICE;
}

export function costUsd(model: string, u: TokenUsage): number {
  const p = priceOf(model);
  return (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheWriteTokens * p.cacheWrite + u.cacheReadTokens * p.cacheRead) / 1e6;
}

/** Worst-case cost of one call: every input token written to cache, every output token used. */
export function worstCaseUsd(model: string, inputTokens: number, maxTokens: number): number {
  const p = priceOf(model);
  return (inputTokens * Math.max(p.input, p.cacheWrite) + maxTokens * p.output) / 1e6;
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export class SpendTracker {
  private day = '';
  private spent = 0;
  private reserved = 0;

  constructor(private readonly now: () => number = Date.now) {}

  private roll(): void {
    const today = utcDay(this.now());
    if (today !== this.day) {
      this.day = today;
      this.spent = 0;
      this.reserved = 0;
    }
  }

  /** Reserve `amount` if it fits under `capUsd`. Returns a settle function, or null when the cap would be passed. */
  reserve(amount: number, capUsd: number): ((actual: number) => void) | null {
    this.roll();
    if (this.spent + this.reserved + amount > capUsd) return null;
    this.reserved += amount;
    const day = this.day;
    let settled = false;
    return (actual: number) => {
      if (settled) return;
      settled = true;
      this.roll();
      if (this.day !== day) return;
      this.reserved = Math.max(0, this.reserved - amount);
      this.spent += actual;
    };
  }

  spentToday(): number {
    this.roll();
    return this.spent;
  }
}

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
    if (this.hits.size > 10_000) this.prune(dayAgo);
    return 0;
  }

  private prune(dayAgo: number): void {
    for (const [k, v] of this.hits) if (!v.some((h) => h > dayAgo)) this.hits.delete(k);
  }
}
