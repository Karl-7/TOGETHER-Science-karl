import { describe, expect, it } from 'vitest';
import { NAMES_KEY, loadNames, parseNames, saveNames, whoHas } from './turns';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('parseNames', () => {
  it('splits on commas of any width and semicolons, trimming and dropping blanks', () => {
    expect(parseNames(' Ama, Kofi;Linh，Juma、 ,, ')).toEqual(['Ama', 'Kofi', 'Linh', 'Juma']);
    expect(parseNames('')).toEqual([]);
  });
});

describe('whoHas', () => {
  const names = ['Ama', 'Kofi', 'Linh'];
  it('moves every job one child along each turn and wraps round', () => {
    expect([0, 1, 2, 3].map((j) => whoHas(names, 0, j))).toEqual(['Ama', 'Kofi', 'Linh', 'Ama']);
    expect([0, 1, 2, 3].map((j) => whoHas(names, 1, j))).toEqual(['Kofi', 'Linh', 'Ama', 'Kofi']);
    expect(whoHas(names, 3, 0)).toBe('Ama');
  });
  it('is empty without names', () => expect(whoHas([], 4, 0)).toBe(''));
});

describe('persistence', () => {
  it('saves under the namespaced key and loads the same names back', () => {
    const s = memory();
    saveNames(['Ama', 'Kofi'], s);
    expect(s.m.get(NAMES_KEY)).toBe('Ama, Kofi');
    expect(NAMES_KEY.startsWith('together.')).toBe(true);
    expect(loadNames(s)).toEqual(['Ama', 'Kofi']);
  });
  it('survives storage that throws or is missing', () => {
    const bad = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadNames(bad)).toEqual([]);
    expect(() => saveNames(['Ama'], bad)).not.toThrow();
    expect(loadNames(memory())).toEqual([]);
  });
});
