import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson, hashManifest, hashManifestAsync, sha256Hex } from './hash';
import { manifest } from './testkit';

describe('hashManifest', () => {
  it('matches a reference SHA-256 for many lengths', () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const s = 'aé'.repeat(n);
      expect(sha256Hex(new TextEncoder().encode(s))).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });

  it('is independent of key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe('{"a":{"c":null,"d":[1,{"x":1,"y":2}]},"b":1}');
    expect(hashManifest({ b: 1, a: 2 })).toBe(hashManifest({ a: 2, b: 1 }));
  });

  it('changes with content but not with status records', () => {
    const m = manifest();
    const h = hashManifest(m);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashManifest({ ...m, title: 'Other' })).not.toBe(h);
    expect(hashManifest({ ...m, status: { ...m.status, validation: 'hardware-tested' } })).toBe(h);
    expect(hashManifest({ ...m, status: { ...m.status, validation: 'hardware-tested' } }, { includeStatus: true })).not.toBe(h);
  });

  it('gives the same digest through WebCrypto', async () => {
    const m = manifest();
    expect(await hashManifestAsync(m)).toBe(hashManifest(m));
  });
});
