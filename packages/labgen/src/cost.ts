/**
 * A dollar cap on one lab request (all its model calls together, so each call is under it too). Before a call the
 * cap bounds max_tokens by what is left after the worst-case input cost; after it the real usage is charged.
 * Prices are Anthropic first-party list prices in USD per million tokens (claude-api reference, cached 2026-11-03).
 */

interface Price {
  input: number;
  output: number;
}

const PRICES: Record<string, Price> = {
  'claude-fable-5-2': { input: 8, output: 40 },
  'claude-fable-5-1': { input: 10, output: 50 },
  'claude-fable-5': { input: 10, output: 50 },
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-opus-4-8': { input: 5, output: 25 },
  'claude-opus-4-7': { input: 5, output: 25 },
  'claude-opus-4-6': { input: 5, output: 25 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-haiku-4-5': { input: 1, output: 5 },
};

/** A model not in the list is priced as the dearest one, so the cap still holds. */
const DEAREST: Price = Object.values(PRICES).reduce((a, b) => (b.output > a.output ? b : a));
/** Fast output mode doubles both prices on the models that offer it. */
const FAST_FACTOR = 2;
/** Writing the prompt cache costs 1.25x input, reading it 0.1x (published cache multipliers). */
const CACHE_WRITE = 1.25;
const CACHE_READ = 0.1;
/** Fewer characters per token than any real text, so the input estimate is an upper bound. */
const CHARS_PER_TOKEN_LOW = 2;

export function priceOf(model: string, fast: boolean): Price {
  const p = PRICES[model] ?? DEAREST;
  const f = fast ? FAST_FACTOR : 1;
  return { input: (p.input * f) / 1e6, output: (p.output * f) / 1e6 };
}

export class BudgetError extends Error {
  constructor() {
    super('over budget');
    this.name = 'BudgetError';
  }
}

export interface UsageLike {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export class CostBudget {
  private spent = 0;

  constructor(private readonly maxUsd: number) {}

  spentUsd() {
    return this.spent;
  }

  /**
   * The max_tokens a call may ask for: at most `wanted`, and no more than the money left after its input, counted
   * as if every input token were a cache write. Throws BudgetError when less than a tenth of `wanted` is left.
   */
  maxTokens(model: string, fast: boolean, inputChars: number, wanted: number): number {
    const p = priceOf(model, fast);
    const inputCost = Math.ceil(inputChars / CHARS_PER_TOKEN_LOW) * p.input * CACHE_WRITE;
    const left = this.maxUsd - this.spent - inputCost;
    const allowed = Math.min(wanted, Math.floor(left / p.output));
    if (allowed < wanted / 10) throw new BudgetError();
    return allowed;
  }

  /** Charge a finished call (thinking tokens are billed as output and are in output_tokens). */
  charge(model: string, fast: boolean, u: UsageLike) {
    const p = priceOf(model, fast);
    this.spent +=
      (u.input_tokens ?? 0) * p.input +
      (u.cache_creation_input_tokens ?? 0) * p.input * CACHE_WRITE +
      (u.cache_read_input_tokens ?? 0) * p.input * CACHE_READ +
      (u.output_tokens ?? 0) * p.output;
  }
}
