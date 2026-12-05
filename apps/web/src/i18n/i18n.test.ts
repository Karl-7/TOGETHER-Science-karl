import { describe, expect, it } from 'vitest';
import { defineDictionary, formatNumber, formatQuantity, translate, type Dictionary } from './core';
import { common } from './common';
import { shellMessages } from '../shell/messages';
import { designMessages } from '../design/messages';
import { statusMessages } from '../design/StatusLine';

const dict = defineDictionary(
  { 'a.hello': 'Hello {name}', 'a.period': 'Period {T}' },
  { 'a.hello': 'Hej {name}', 'a.period': 'Periodtid {T}' },
);

describe('translate', () => {
  it('looks up the locale and fills placeholders', () => {
    expect(translate(dict, 'en', 'a.hello', { name: 'Ada' })).toBe('Hello Ada');
    expect(translate(dict, 'sv', 'a.hello', { name: 'Ada' })).toBe('Hej Ada');
  });

  it('formats numeric placeholders for the locale', () => {
    expect(translate(dict, 'en', 'a.period', { T: 1.42 })).toBe('Period 1.42');
    expect(translate(dict, 'sv', 'a.period', { T: 1.42 })).toBe('Periodtid 1,42');
  });

  it('falls back to English, then to the key', () => {
    const partial = { en: { 'x.only': 'Only English' }, sv: {} } as unknown as Dictionary<{ 'x.only': string }>;
    expect(translate(partial, 'sv', 'x.only')).toBe('Only English');
    expect(translate(dict, 'sv', 'missing.key' as 'a.hello')).toBe('missing.key');
  });

  it('leaves unknown placeholders in place', () => {
    expect(translate(dict, 'en', 'a.hello')).toBe('Hello {name}');
  });
});

describe('formatNumber', () => {
  it('uses a decimal comma in Swedish and a point in English without changing the value', () => {
    expect(formatNumber(1.4183, 'en')).toBe('1.4183');
    expect(formatNumber(1.4183, 'sv')).toBe('1,4183');
    expect(formatNumber(0.5, 'sv', { minimumFractionDigits: 2 })).toBe('0,50');
  });

  it('groups thousands per locale and keeps non-finite values readable', () => {
    expect(formatNumber(32767, 'en')).toBe('32,767');
    expect(formatNumber(32767, 'sv').replace(/\s/g, ' ')).toBe('32 767');
    expect(formatNumber(Number.NaN, 'sv')).toBe('NaN');
  });
});

describe('formatQuantity', () => {
  it('keeps the unit exactly as written, joined by a no-break space', () => {
    expect(formatQuantity(1.42, 's', 'sv')).toBe('1,42 s');
    expect(formatQuantity(9.81, 'm/s^2', 'sv')).toBe('9,81 m/s^2');
    expect(formatQuantity(18, 'mm', 'en')).toBe('18 mm');
  });
});

describe('dictionaries', () => {
  it.each([
    ['shell', shellMessages],
    ['common', common],
    ['design', designMessages],
    ['status', statusMessages],
  ] as const)('%s has the same keys and no empty text in every locale', (_name, d) => {
    expect(Object.keys(d.sv).sort()).toEqual(Object.keys(d.en).sort());
    for (const v of [...Object.values(d.en), ...Object.values(d.sv)]) expect(v.trim()).not.toBe('');
  });

  it('keeps placeholders identical across locales', () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const d of [shellMessages, common, designMessages, statusMessages] as Dictionary[]) {
      for (const k of Object.keys(d.en)) expect(vars((d.sv as Record<string, string>)[k]!)).toEqual(vars(d.en[k]!));
    }
  });

  it('uses the agreed Swedish physics terms', () => {
    expect(common.sv['term.period']).toBe('Periodtid');
    expect(common.sv['term.pendulum']).toBe('Pendel');
    expect(common.sv['term.measurement']).toBe('Mätning');
    expect(common.sv['term.uncertainty']).toBe('Osäkerhet');
  });
});
