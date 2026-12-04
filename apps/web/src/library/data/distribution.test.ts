import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '@together/compiler';
import type { ExperimentManifest } from '@together/protocol';
import { forkPackage, nextVersion, repack, verifyPackage } from './packages';
import { newerThan, type PublishedPackage } from './shared';
import { hardwareRecord } from './validation';

const yaml = readFileSync(new URL('../../../../../experiments/kinematics.constant-speed/experiment.yaml', import.meta.url), 'utf8');
const base = parseManifest(yaml).manifest as ExperimentManifest;

const tested = (): ExperimentManifest => ({
  ...structuredClone(base),
  status: {
    validation: 'hardware-tested',
    hardwareTested: [{ configurationHash: 'bridge-ws:distance_sensor@4', boardId: 'atech-10', date: '2026-12-04', evidence: 'evidence/run-1.json' }],
    reviewedBy: [{ role: 'teacher', date: '2026-12-04', note: 'ok' }],
  },
});

describe('forkPackage', () => {
  it('resets evidence to draft, points at its parent and credits author and publisher', async () => {
    const parent = tested();
    const { bytes } = await repack(parent);
    const f = await forkPackage(parent, bytes, 'Teacher B', 'Teacher A', { repeats: 5 });
    expect(f.manifest.status).toEqual({ validation: 'draft', hardwareTested: [], reviewedBy: [] });
    expect(f.manifest.provenance.parent).toMatchObject({ id: base.id, version: base.version });
    expect(f.manifest.provenance.authors).toEqual(['Teacher B']);
    expect(f.manifest.provenance.changelog[0]!.note).toContain(base.provenance.authors[0]!);
    expect(f.manifest.provenance.changelog[0]!.note).toContain('published by Teacher A');
    expect(f.manifest.acquisition.trials.repeats).toBe(5);
    const v = await verifyPackage(f.bytes);
    expect(v.ok).toBe(true);
  });
});

describe('nextVersion', () => {
  it('bumps a wording change as a patch and keeps compatibility, without carrying evidence over', async () => {
    const next = await nextVersion(tested(), undefined, 'Teacher A', { question: 'How fast does the card move?' }, '');
    expect(next.manifest.version).toBe('0.1.1');
    expect(next.diff.invalidatesCompatibility).toBe(false);
    expect(next.manifest.status.hardwareTested).toEqual([]);
    expect(next.manifest.status.validation).toBe('schema-valid');
  });

  it('bumps a method change as major, flags it as breaking and resets to draft', async () => {
    const next = await nextVersion(tested(), undefined, 'Teacher A', { repeats: 6 }, 'More trials');
    expect(next.manifest.version).toBe('1.0.0');
    expect(next.diff.invalidatesCompatibility).toBe(true);
    expect(next.manifest.status.validation).toBe('draft');
  });

  it('refuses a version with no changes', async () => {
    await expect(nextVersion(base, undefined, 'Teacher A', {}, '')).rejects.toThrow(/Nothing changed/);
  });
});

describe('verifyPackage', () => {
  it('rejects a damaged archive with reasons', async () => {
    const { bytes } = await repack(base);
    const bad = new Uint8Array(bytes);
    const i = bad.length >> 1;
    bad[i] = bad[i]! ^ 0xff;
    const v = await verifyPackage(bad);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reasons.length).toBeGreaterThan(0);
  });
});

describe('hardwareRecord', () => {
  it('needs an evidence link and a matching configuration hash', () => {
    const m = tested();
    expect(hardwareRecord(m, 'bridge-ws:distance_sensor@4').matches).toBe(true);
    expect(hardwareRecord(m, 'recorded:distance_sensor@4').matches).toBe(false);
    expect(hardwareRecord(m).matches).toBe(false);
    m.status.hardwareTested[0]!.evidence = ' ';
    expect(hardwareRecord(m, 'bridge-ws:distance_sensor@4').record).toBeUndefined();
  });
});

describe('newerThan', () => {
  const pub = (version: string, withdrawn = false): PublishedPackage => ({
    key: `${base.id}@${version}`, manifest: { ...base, version }, bytes: new Uint8Array(), packageHash: '', publishedAt: '',
    publisher: { workspaceId: 'teacher-a', name: 'Teacher A' }, ...(withdrawn ? { withdrawn: { at: '', reason: 'x' } } : {}),
  });
  it('offers the newest version that is not withdrawn', () => {
    expect(newerThan([pub('0.1.0'), pub('0.2.0'), pub('0.3.0', true)], base.id, '0.1.0')?.manifest.version).toBe('0.2.0');
    expect(newerThan([pub('0.1.0')], base.id, '0.1.0')).toBeUndefined();
  });
});
