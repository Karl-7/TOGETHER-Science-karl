import { describe, expect, it } from 'vitest';
import { ExperimentManifest } from '@together/protocol';
import { acceptBlock, applyPatch, blankManifest, blockOfPath, bumpVersion, changedBlocks } from './model';
import { dimensionOfExpression } from './dimension';

const L = { L: 1 };
const T = { T: 1 };
const A = { L: 1, T: -2 };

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

describe('blocks', () => {
  it('accepts only the chosen block from a proposal', () => {
    const cur = blankManifest();
    const prop = structuredClone(cur);
    prop.title = 'New title';
    prop.analysis = [{ id: 'fit', op: 'linear_fit', inputs: {}, params: {} }];
    expect(changedBlocks(cur, prop)).toEqual(['question', 'interpret']);
    const after = acceptBlock(cur, prop, 'interpret');
    expect(after.analysis).toHaveLength(1);
    expect(after.title).toBe(cur.title);
  });
  it('maps diagnostic paths to the block that edits them', () => {
    const m = blankManifest();
    m.variables.push({ id: 'h', label: 'H', quantity: 'length', unit: 'cm', role: 'independent', source: { kind: 'condition' } });
    expect(blockOfPath(m, '/variables/0/unit')).toBe('changes');
    expect(blockOfPath(m, '/apparatus/requires/0')).toBe('measure');
    expect(blockOfPath(m, '/acquisition/trials/repeats')).toBe('repeat');
  });
  it('bumps versions', () => {
    expect(bumpVersion('1.2.3', 'patch')).toBe('1.2.4');
    expect(bumpVersion('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpVersion('1.2.3', 'major')).toBe('2.0.0');
  });
});

describe('model dimension check', () => {
  it('accepts a consistent pendulum period', () => {
    expect(dimensionOfExpression('2*pi*sqrt(L/g)', { L, g: A })).toEqual(T);
  });
  it('rejects adding length and time', () => {
    expect(() => dimensionOfExpression('L + t', { L, t: T })).toThrow(/Cannot add/);
  });
  it('rejects unknown symbols and unsafe tokens', () => {
    expect(() => dimensionOfExpression('L*k', { L })).toThrow(/not a declared symbol/);
    expect(() => dimensionOfExpression('L;alert(1)', { L })).toThrow();
  });
});
