import { describe, expect, it } from 'vitest';
import { defineDictionary, formatNumber, formatQuantity, translate, type Dictionary } from './core';
import { common } from './common';
import { shellMessages } from '../shell/messages';
import { designMessages } from '../design/messages';
import { statusMessages } from '../design/StatusLine';
import { creatorMessages, localizeRuntime, runtimeMessages } from '../creator/messages';
import { courseMessages } from '../course/messages';
import { propsMessages } from '../props/messages';
import { titrationMessages } from '../experiences/titration-3d/messages';
import { lightMessages } from '../experiences/pour-3d/messages';
import { lessonMessages } from '../experiences/_shared/lessonMessages';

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
    ['creator', creatorMessages],
    ['runtime', runtimeMessages],
    ['course', courseMessages],
    ['props', propsMessages],
    ['titration-3d', titrationMessages],
    ['pour-3d', lightMessages],
    ['lesson', lessonMessages],
  ] as const)('%s has the same keys and no empty text in every locale', (_name, d) => {
    expect(Object.keys(d.sv).sort()).toEqual(Object.keys(d.en).sort());
    for (const v of [...Object.values(d.en), ...Object.values(d.sv)]) expect(v.trim()).not.toBe('');
  });

  it('keeps placeholders identical across locales', () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const d of [shellMessages, common, designMessages, statusMessages, creatorMessages, runtimeMessages, courseMessages, propsMessages, titrationMessages, lightMessages, lessonMessages] as Dictionary[]) {
      for (const k of Object.keys(d.en)) expect(vars((d.sv as Record<string, string>)[k]!)).toEqual(vars(d.en[k]!));
    }
  });

  it('gives every run-time English message its own text, so it can be looked up', () => {
    const en = Object.values(runtimeMessages.en);
    expect(new Set(en).size).toBe(en.length);
  });

  it('uses the agreed Swedish physics terms', () => {
    expect(common.sv['term.period']).toBe('Periodtid');
    expect(common.sv['term.pendulum']).toBe('Pendel');
    expect(common.sv['term.measurement']).toBe('Mätning');
    expect(common.sv['term.uncertainty']).toBe('Osäkerhet');
  });
});

describe('localizeRuntime', () => {
  it('leaves English as sent and translates known run-time text', () => {
    expect(localizeRuntime('Designing the lab', 'en')).toBe('Designing the lab');
    expect(localizeRuntime('Designing the lab', 'sv')).toBe('Designar labbet');
  });

  it('translates known sentences of a joined message and keeps unknown wording', () => {
    expect(localizeRuntime('The community cannot be reached right now. Your lab is still saved on this device.', 'sv')).toBe(
      'Det går inte att nå communityn just nu. Labbet finns kvar på den här enheten.',
    );
    expect(localizeRuntime('Rate limit hit. Your lab is still saved on this device.', 'sv')).toBe(
      'Rate limit hit. Labbet finns kvar på den här enheten.',
    );
  });
});
