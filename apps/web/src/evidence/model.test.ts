import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { evidenceRefs, repoPath, statusCounts, STATUSES, type ClaimsFile } from './model';
import { evidenceMessages } from './messages';

const claims = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../evidence/claims.json', import.meta.url)), 'utf8')) as ClaimsFile;

describe('evidence page model', () => {
  const files = {
    'evidence/firmware/b.txt': '/u/b',
    'evidence/firmware/a.sha256': '/u/a',
    'fixtures/recorded/x.ndjson': '/u/x',
  };

  it('splits references, links served files and keeps the rest as paths', () => {
    expect(evidenceRefs('fixtures/recorded/x.ndjson; tests/referee/runtime.test.ts', files)).toEqual([
      { path: 'fixtures/recorded/x.ndjson', url: '/u/x' },
      { path: 'tests/referee/runtime.test.ts' },
    ]);
  });

  it('expands a folder reference to the files in it', () => {
    expect(evidenceRefs('evidence/firmware/', files).map((r) => r.path)).toEqual(['evidence/firmware/a.sha256', 'evidence/firmware/b.txt']);
    expect(evidenceRefs('evidence/missing/', files)).toEqual([{ path: 'evidence/missing/' }]);
  });

  it('treats an empty field as no evidence, never invents one', () => {
    expect(evidenceRefs('', files)).toEqual([]);
    expect(evidenceRefs(undefined, files)).toEqual([]);
  });

  it('maps glob keys to repo paths', () => {
    expect(repoPath('../../../../evidence/hardware/a.json')).toBe('evidence/hardware/a.json');
  });

  it('counts the repo claims by status with nothing dropped', () => {
    const counts = statusCounts(claims.claims);
    expect(counts.reduce((n, [, c]) => n + c, 0)).toBe(claims.claims.length);
    for (const [s] of counts) expect(STATUSES as readonly string[]).toContain(s);
  });

  it('has Swedish text for every string, including every status', () => {
    expect(Object.keys(evidenceMessages.sv).sort()).toEqual(Object.keys(evidenceMessages.en).sort());
    for (const s of STATUSES) expect(evidenceMessages.en[`status.${s}`]).toBeTruthy();
  });
});
