import { describe, expect, it } from 'vitest';
import { ExperimentManifest } from '@together/protocol';
import { acceptSection, applyPatch, blankManifest, bumpVersion, changedSections, placePath, sectionOfPath } from './model';
import { studioMessages } from './messages';

describe('blank experiment', () => {
  it('is schema-valid', () => {
    expect(ExperimentManifest.safeParse(blankManifest()).success).toBe(true);
  });
});

describe('remedy patches', () => {
  it('replaces, adds and removes by JSON pointer without touching the input', () => {
    const m = blankManifest();
    m.variables.push({ id: 'd', label: 'D', quantity: 'length', unit: 'mm', role: 'observed', source: { kind: 'channel', capability: 'x' } });
    const out = applyPatch(m, [
      { op: 'replace', path: '/variables/0/unit', value: 'm' },
      { op: 'add', path: '/apparatus/objects/-', value: 'ruler' },
      { op: 'remove', path: '/acquisition/minRateHz' },
    ]);
    expect(out.variables[0]!.unit).toBe('m');
    expect(out.apparatus.objects).toEqual(['ruler']);
    expect(m.variables[0]!.unit).toBe('mm');
  });
});

describe('remedy patch safety', () => {
  it('refuses prototype keys and paths without a leading slash', () => {
    const m = blankManifest();
    expect(() => applyPatch(m, [{ op: 'add', path: '/__proto__/polluted', value: 1 }])).toThrow();
    expect(() => applyPatch(m, [{ op: 'replace', path: '/constructor/prototype/x', value: 1 }])).toThrow();
    expect(() => applyPatch(m, [{ op: 'replace', path: 'title', value: 'x' }])).toThrow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('sections', () => {
  it('accepts only the chosen section from a proposal', () => {
    const cur = blankManifest();
    const prop = structuredClone(cur);
    prop.title = 'New title';
    prop.analysis = [{ id: 'fit', op: 'linear_fit', inputs: {}, params: {} }];
    expect(changedSections(cur, prop)).toEqual(['question', 'analysis']);
    const after = acceptSection(cur, prop, 'analysis');
    expect(after.analysis).toHaveLength(1);
    expect(after.title).toBe(cur.title);
  });
  it('maps diagnostic paths to the section that edits them', () => {
    const m = blankManifest();
    m.variables.push({ id: 'h', label: 'H', quantity: 'length', unit: 'cm', role: 'independent', source: { kind: 'condition' } });
    m.variables.push({ id: 'd', label: 'D', quantity: 'length', unit: 'mm', role: 'observed', source: { kind: 'channel', capability: 'tof.min_distance' } });
    expect(sectionOfPath(m, '/variables/0/unit')).toBe('procedure');
    expect(sectionOfPath(m, '/variables/1')).toBe('measurement');
    expect(sectionOfPath(m, '/apparatus/requires/0')).toBe('apparatus');
    expect(sectionOfPath(m, '/safety/scope')).toBe('apparatus');
    expect(sectionOfPath(m, '/acquisition/trials/repeats')).toBe('procedure');
    expect(sectionOfPath(m, '/acquisition/minRateHz')).toBe('measurement');
    expect(sectionOfPath(m, '/learner/prompts/0')).toBe('question');
    expect(sectionOfPath(m, '/visualization/bindings/0/unit')).toBe('visualization');
  });
  it('places a diagnostic at its field, its row, or the first field inside', () => {
    const rendered = ['/variables/3', '/variables/3/label', '/variables/3/source', '/safety/scope'];
    expect(placePath('/safety/scope', rendered)).toBe('/safety/scope');
    expect(placePath('/variables/3/source/capability', rendered)).toBe('/variables/3/source');
    expect(placePath('/variables/3', rendered)).toBe('/variables/3');
    expect(placePath('/variables', ['/variables/0/label'])).toBe('/variables/0/label');
    expect(placePath('/models/0/expression', rendered)).toBeUndefined();
  });
  it('bumps versions', () => {
    expect(bumpVersion('1.2.3', 'patch')).toBe('1.2.4');
    expect(bumpVersion('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpVersion('1.2.3', 'major')).toBe('2.0.0');
  });
});

describe('studio text', () => {
  it('has Swedish for every English key with the same placeholders', () => {
    const d = studioMessages as unknown as { en: Record<string, string>; sv: Record<string, string> };
    const en = d.en ?? (studioMessages as unknown as Record<string, Record<string, string>>)['en'];
    const sv = d.sv ?? (studioMessages as unknown as Record<string, Record<string, string>>)['sv'];
    expect(en).toBeTruthy();
    for (const [k, v] of Object.entries(en)) {
      expect(sv[k], k).toBeTruthy();
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
      expect(ph(sv[k]!), k).toBe(ph(v));
      expect(v, k).not.toMatch(/—/);
    }
  });
});
