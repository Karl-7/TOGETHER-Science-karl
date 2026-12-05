import { beforeEach, describe, expect, it, vi } from 'vitest';
import { approve3d, isApproved3d, waitsForApproval } from './approve3d';

describe('3D after the teacher approves the demo', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  });

  it('remembers approval per lab', () => {
    expect(isApproved3d('a')).toBe(false);
    approve3d('a');
    approve3d('a');
    expect(isApproved3d('a')).toBe(true);
    expect(isApproved3d('b')).toBe(false);
  });

  it("asks only for the teacher's own labs, until they say yes", () => {
    expect(waitsForApproval(true, false)).toBe(true);
    expect(waitsForApproval(true, true)).toBe(false);
    expect(waitsForApproval(false, false)).toBe(false);
  });
});
