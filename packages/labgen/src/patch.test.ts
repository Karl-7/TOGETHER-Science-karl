import { describe, expect, it } from 'vitest';
import { applyPatch, readOps, readPatchReply } from './patch';

const doc = () => ({ title: 'A', list: [1, 2, 3], nested: { 'a/b': { c: 1 } } });

describe('applyPatch', () => {
  it('adds, replaces and removes in order without touching the input', () => {
    const input = doc();
    const r = applyPatch(input, [
      { op: 'replace', path: '/title', value: 'B' },
      { op: 'add', path: '/list/0', value: 0 },
      { op: 'add', path: '/list/-', value: 4 },
      { op: 'remove', path: '/list/2' },
      { op: 'replace', path: '/nested/a~1b/c', value: { deep: true } },
    ]);
    expect(r).toEqual({ ok: true, doc: { title: 'B', list: [0, 1, 3, 4], nested: { 'a/b': { c: { deep: true } } } } });
    expect(input).toEqual(doc());
  });

  it('creates a missing key on replace and ignores removing a missing key', () => {
    expect(applyPatch(doc(), [{ op: 'replace', path: '/summary', value: 'S' }, { op: 'remove', path: '/nope' }])).toMatchObject({ ok: true, doc: { summary: 'S' } });
  });

  it('replaces the whole document', () => {
    expect(applyPatch(doc(), [{ op: 'replace', path: '', value: { title: 'New' } }])).toEqual({ ok: true, doc: { title: 'New' } });
    expect(applyPatch(doc(), [{ op: 'replace', path: '', value: [1] }]).ok).toBe(false);
  });

  it('reports the first operation that cannot be applied, with the state before it', () => {
    const r = applyPatch(doc(), [
      { op: 'replace', path: '/title', value: 'B' },
      { op: 'replace', path: '/list/3', value: 9 },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/^ops\[1\]: index 3/);
    expect(r.doc.title).toBe('B');
    expect(applyPatch(doc(), [{ op: 'replace', path: '/missing/x', value: 1 }]).ok).toBe(false);
    expect(applyPatch(doc(), [{ op: 'replace', path: 'title', value: 1 }]).ok).toBe(false);
    expect(applyPatch(doc(), [{ op: 'add', path: '/list/x', value: 1 }]).ok).toBe(false);
  });

  it('refuses prototype paths', () => {
    expect(applyPatch(doc(), [{ op: 'replace', path: '/__proto__/polluted', value: 1 }]).ok).toBe(false);
    expect(applyPatch(doc(), [{ op: 'add', path: '/nested/constructor', value: 1 }]).ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('reading replies', () => {
  it('reads operations up to the first malformed one', () => {
    expect(readOps({ ops: [{ op: 'set', path: '/a', value: 1 }, { op: 'remove', path: '/b' }, { op: 'move', path: '/c' }, { op: 'remove', path: '/d' }] })).toEqual([
      { op: 'replace', path: '/a', value: 1 },
      { op: 'remove', path: '/b' },
    ]);
    expect(readOps({ title: 'x' })).toBeUndefined();
  });

  it('classifies a reply', () => {
    expect(readPatchReply({ ops: [{ op: 'remove', path: '/a' }] })).toEqual({ kind: 'ops', ops: [{ op: 'remove', path: '/a' }] });
    expect(readPatchReply({ ops: [{ op: 'remove' }] })).toEqual({ kind: 'invalid' });
    expect(readPatchReply({ rewrite: true })).toEqual({ kind: 'rewrite' });
    expect(readPatchReply({ title: 'T', scene: { objects: [] } })).toMatchObject({ kind: 'lab' });
    expect(readPatchReply('nope')).toEqual({ kind: 'invalid' });
  });
});
