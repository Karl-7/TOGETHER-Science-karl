import { describe, expect, it } from 'vitest';
import { BudgetError, CostBudget, priceOf } from './cost';

describe('CostBudget', () => {
  it('leaves max_tokens alone when the cap is far away', () => {
    expect(new CostBudget(5).maxTokens('claude-opus-5-5', true, 40_000, 8000)).toBe(8000);
  });

  it('bounds max_tokens so the worst case stays under the cap', () => {
    const b = new CostBudget(0.1);
    const n = b.maxTokens('claude-opus-5-5', false, 20_000, 8000);
    const p = priceOf('claude-opus-5-5', false);
    expect(n).toBeLessThan(8000);
    expect((20_000 / 2) * p.input * 1.25 + n * p.output).toBeLessThanOrEqual(0.1);
  });

  it('charges real usage and refuses once the money is gone', () => {
    const b = new CostBudget(5);
    b.charge('claude-opus-5-5', true, { input_tokens: 10_000, output_tokens: 120_000 });
    expect(b.spentUsd()).toBeCloseTo(10_000 * 8e-6 + 120_000 * 40e-6);
    expect(() => b.maxTokens('claude-opus-5-5', true, 40_000, 8000)).toThrow(BudgetError);
  });

  it('prices an unknown model as the dearest one', () => {
    expect(priceOf('some-new-model', false).output).toBeGreaterThanOrEqual(priceOf('claude-fable-5-1', false).output);
  });
});
