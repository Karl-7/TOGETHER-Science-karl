import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseExpression } from '@together/compiler';
import type { ModelSpec } from '@together/protocol';
import { LiveEquation, speak } from './index';
import { equationMessages } from './messages';

const pendulum: ModelSpec = {
  id: 'small_angle',
  label: 'Simple pendulum',
  expression: '2*pi*sqrt(L/g)',
  output: { symbol: 'T', quantity: 'time', unit: 's' },
  symbols: {
    L: { quantity: 'length', unit: 'm', from: 'var:length' },
    g: { quantity: 'acceleration', unit: 'm/s^2', value: 9.82 },
  },
  assumptions: [],
};
const values = {
  L: { value: 0.4, unit: 'm', evidence: 'measured' as const, source: 'Ruler entry' },
  T: { value: 1.274, unit: 's', evidence: 'derived' as const, source: 'Analysis: period' },
};

describe('LiveEquation markup', () => {
  it('typesets symbols as buttons with evidence underlines and a spoken form, never raw HTML', () => {
    const html = renderToStaticMarkup(<LiveEquation model={pendulum} values={values} />);
    expect(html).toContain('leq-sym--measured');
    expect(html).toContain('leq-sym--derived');
    expect(html).toContain('T equals 2 pi times the square root of L over g');
    expect(html).toContain('Theory');
    expect(html).toContain('Measured − theory');
    expect(html).not.toMatch(/<script|dangerouslySetInnerHTML/);
  });

  it('shows an unreadable expression as text, not markup', () => {
    const html = renderToStaticMarkup(<LiveEquation model={{ ...pendulum, expression: '<img src=x onerror=alert(1)>' }} values={values} />);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('keeps symbols and sources behind a toggle in compact mode', () => {
    const html = renderToStaticMarkup(<LiveEquation model={pendulum} values={values} compact />);
    expect(html).toContain('leq--compact');
    expect(html).toMatch(/aria-expanded="false"/);
    expect(html).toMatch(/<ul[^>]*class="leq-chips"[^>]*hidden=""/);
    const full = renderToStaticMarkup(<LiveEquation model={pendulum} values={values} />);
    expect(full).not.toMatch(/<ul[^>]*class="leq-chips"[^>]*hidden/);
  });

  // Server rendering always reads the store's initial (English) locale, so Swedish is checked on the parts directly.
  it('reads the equation aloud in Swedish', () => {
    expect(`T ${equationMessages.sv.equals} ${speak(parseExpression('2*pi*sqrt(L/g)'), (x) => x, [], 'sv')}`).toBe('T är lika med 2 pi gånger roten ur L genom g');
  });

  it('keeps the Swedish dictionary in step with English', () => {
    expect(Object.keys(equationMessages.sv).sort()).toEqual(Object.keys(equationMessages.en).sort());
    expect(speak(parseExpression('g*T^2/(4*pi^2)'), (s) => s, [], 'sv')).toBe('bråket g gånger T i kvadrat, genom 4 gånger pi i kvadrat, slut på bråket');
  });
});
