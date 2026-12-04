import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashManifest } from '@together/compiler';
import {
  LIMITS, PackageError, buildIndex, bumpVersion, checkFiles, describePath, diffManifests, forkManifest,
  packExperiment, sha256Hex, toBytes, unpackExperiment,
} from './index.js';
import { MANIFEST_YAML, PNG, forge, manifestObject, packageFiles } from './test-helpers.js';

const enc = (s: string) => new TextEncoder().encode(s);
const codes = (r: { diagnostics: { code: string }[] }) => r.diagnostics.map((d) => d.code);
const packed = () => packExperiment(packageFiles(), { packedAt: '2026-12-04T22:00:00.000Z' });

describe('sha256', () => {
  it('matches node:crypto across block boundaries', () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 1000]) {
      const data = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 0xff);
      expect(sha256Hex(data)).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });
});

describe('pack / unpack', () => {
  it('round-trips every file, the manifest and the hashes', async () => {
    const p = await packed();
    const u = await unpackExperiment(p.archive);
    expect(u.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(u.ok).toBe(true);
    expect(u.manifest?.id).toBe('kinematics.distance-basics');
    expect(Object.keys(u.files).sort()).toEqual(Object.keys(packageFiles()).sort());
    expect(u.files).toEqual(toBytes(packageFiles()));
    expect(u.meta?.manifestHash).toBe(await hashManifest(u.manifest!));
    expect(u.meta?.packageHash).toBe(p.hash);
    const labels = Object.fromEntries(u.meta!.files.filter((f) => f.label).map((f) => [f.path, f.label]));
    expect(labels).toEqual({ 'fixtures/recorded/static.ndjson': 'physical-recorded', 'fixtures/synthetic-ramp.csv': 'synthetic-fixture' });
  });

  it('gives the same package hash regardless of pack time, and a new one when content changes', async () => {
    const a = await packExperiment(packageFiles(), { packedAt: '2026-01-01T00:00:00Z' });
    const b = await packExperiment(packageFiles(), { packedAt: '2026-06-01T00:00:00Z' });
    const c = await packExperiment({ ...packageFiles(), 'README.md': '# Changed\n' });
    expect(a.hash).toBe(b.hash);
    expect(c.hash).not.toBe(a.hash);
  });

  it('refuses to pack folders that break the format', async () => {
    const err = await packExperiment({ ...packageFiles(), 'analysis.py': 'print(1)' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PackageError);
    expect((err as PackageError).diagnostics.map((d) => d.code)).toContain('DISALLOWED_TYPE');
    await expect(packExperiment({ 'README.md': '# x' })).rejects.toBeInstanceOf(PackageError);
  });
});

describe('unpack rejects', () => {
  const rejects = async (archive: Uint8Array, code: string) => {
    const u = await unpackExperiment(archive);
    expect(u.ok).toBe(false);
    expect(u.manifest).toBeUndefined();
    expect(u.files).toEqual({});
    expect(codes(u)).toContain(code);
  };

  it('path traversal', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['../evil.md'] = enc('x'); }), 'UNSAFE_PATH');
    await rejects(forge(archive, (f) => { f['content/../../evil.md'] = enc('x'); }), 'UNSAFE_PATH');
  });

  it('absolute paths', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['/etc/passwd'] = enc('x'); }), 'UNSAFE_PATH');
    await rejects(forge(archive, (f) => { f['C:/Windows/evil.md'] = enc('x'); }), 'UNSAFE_PATH');
  });

  it('symlinks', async () => {
    const { archive } = await packed();
    const forged = forge(archive, (f) => { f['content/link.md'] = enc('/etc/passwd'); }, { attrs: { 'content/link.md': { os: 3, attrs: 0o120777 << 16 } } });
    await rejects(forged, 'SYMLINK');
  });

  it('entries marked executable', async () => {
    const { archive } = await packed();
    const forged = forge(archive, () => {}, { attrs: { 'README.md': { os: 3, attrs: 0o100755 << 16 } } });
    await rejects(forged, 'EXECUTABLE_CONTENT');
  });

  it('files over their size limit', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['assets/huge.png'] = new Uint8Array(LIMITS.asset + 1).fill(1); }), 'FILE_TOO_LARGE');
  });

  it('packages over the total size limit', async () => {
    const { archive } = await packed();
    const big = new Uint8Array(LIMITS.fixture).fill(0x61);
    const forged = forge(archive, (f) => {
      for (let i = 0; i < Math.ceil(LIMITS.total / LIMITS.fixture) + 1; i++) f[`fixtures/recorded/run-${i}.csv`] = big;
    });
    await rejects(forged, 'PACKAGE_TOO_LARGE');
  });

  it.each([
    ['content/helper.js', 'alert(1)'],
    ['content/run.ts', 'export {}'],
    ['analysis.py', 'print(1)'],
    ['assets/tool.exe', 'MZ'],
    ['content/page.html', '<p>hi</p>'],
  ])('disallowed type %s', async (path, body) => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f[path] = enc(body); }), 'DISALLOWED_TYPE');
  });

  it('executable content behind an allowed extension', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['assets/setup.png'] = new Uint8Array([0x4d, 0x5a, 0x90, 0]); }), 'EXECUTABLE_CONTENT');
    await rejects(forge(archive, (f) => { f['content/run.md'] = enc('#!/bin/sh\nrm -rf /\n'); }), 'EXECUTABLE_CONTENT');
  });

  it('embedded <script> and script-bearing SVG', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['content/teacher-notes.md'] = enc('# Notes\n<SCRIPT src="x"></script>\n'); }), 'EMBEDDED_SCRIPT');
    await rejects(forge(archive, (f) => { f['assets/diagram.svg'] = enc('<svg onload="fetch(1)"></svg>'); }), 'EMBEDDED_SCRIPT');
  });

  it('checksum mismatch after tampering', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['content/teacher-notes.md'] = enc('# Tampered\n'); }, { resign: false }), 'CHECKSUM_MISMATCH');
  });

  it('files added after packing', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['content/extra.md'] = enc('# Extra\n'); }, { resign: false }), 'UNLISTED_FILE');
  });

  it('a manifest that no longer matches its recorded hash', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['experiment.yaml'] = enc(MANIFEST_YAML.replace('durationS: 10', 'durationS: 20')); }), 'CHECKSUM_MISMATCH');
  });

  it('unsupported manifest schema version', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (f) => { f['experiment.yaml'] = enc(MANIFEST_YAML.replace('together.experiment/0.1', 'together.experiment/9.0')); }), 'UNSUPPORTED_SCHEMA');
  });

  it('unsupported package format version', async () => {
    const { archive } = await packed();
    await rejects(forge(archive, (_f, meta) => { meta.formatVersion = 99; }), 'UNSUPPORTED_FORMAT_VERSION');
  });

  it('archives that are not packages', async () => {
    await rejects(enc('not a zip at all'), 'NOT_A_PACKAGE');
    const { archive } = await packed();
    const noMeta = forge(archive, () => {});
    const { unzipSync, zipSync } = await import('fflate');
    const files = unzipSync(noMeta);
    delete files['together-package.json'];
    await rejects(zipSync(files), 'META_MISSING');
  });
});

describe('checkFiles', () => {
  it('requires fixtures to be labelled recorded or synthetic', () => {
    const files = toBytes({ ...packageFiles(), 'fixtures/run1.ndjson': '{}\n' });
    expect(codes({ diagnostics: checkFiles(files) })).toContain('FIXTURE_UNLABELLED');
  });

  it('rejects images that are not what their name says, and warns without a README', () => {
    const files = toBytes({ 'experiment.yaml': MANIFEST_YAML, 'assets/photo.jpg': PNG });
    const c = codes({ diagnostics: checkFiles(files) });
    expect(c).toContain('TYPE_MISMATCH');
    expect(c).toContain('README_MISSING');
  });

  it('reserves together-package.json for the packer', () => {
    const files = toBytes({ ...packageFiles(), 'together-package.json': '{}' });
    expect(codes({ diagnostics: checkFiles(files) })).toContain('RESERVED_FILE');
  });
});

describe('forkManifest', () => {
  it('records lineage and never inherits the hardware badge or reviews', async () => {
    const parent = manifestObject();
    const before = structuredClone(parent);
    const fork = await forkManifest(parent, 'B. Lärare');
    expect(fork.id).toBe('kinematics.distance-basics-b-larare');
    expect(fork.version).toBe('0.1.0');
    expect(fork.provenance.parent).toEqual({ id: parent.id, version: '1.2.0', hash: await hashManifest(parent) });
    expect(fork.provenance.authors).toEqual(['B. Lärare']);
    expect(fork.status.validation).toBe('draft');
    expect(fork.status.hardwareTested).toEqual([]);
    expect(fork.status.reviewedBy).toEqual([]);
    expect(parent).toEqual(before);
    expect(buildIndex([{ manifest: fork, packageHash: 'h', href: 'x' }])[0]!.hardwareTested).toBe(false);
  });

  it('can fork as a new version of the same experiment', async () => {
    const fork = await forkManifest(manifestObject(), 'B', { mode: 'version' });
    expect(fork.id).toBe('kinematics.distance-basics');
    expect(fork.version).toBe('1.3.0');
    expect(fork.provenance.parent?.version).toBe('1.2.0');
    expect(fork.status.hardwareTested).toEqual([]);
  });
});

describe('bumpVersion', () => {
  it('bumps each level and rejects non-versions', () => {
    expect(bumpVersion('1.2.3', 'major')).toBe('2.0.0');
    expect(bumpVersion('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpVersion('1.2.3')).toBe('1.2.4');
    expect(() => bumpVersion('1.2')).toThrow();
  });
});

describe('diffManifests', () => {
  const edit = (fn: (m: ReturnType<typeof manifestObject>) => void) => {
    const b = manifestObject();
    fn(b);
    return diffManifests(manifestObject(), b);
  };

  it('finds nothing between identical manifests and ignores evidence/provenance', () => {
    expect(diffManifests(manifestObject(), manifestObject()).changes).toEqual([]);
    const d = edit((m) => { m.status.validation = 'draft'; m.provenance.authors = ['Z']; m.version = '9.9.9'; });
    expect(d.changes).toEqual([]);
    expect(d.suggestedBump).toBeNull();
  });

  it('classifies rewording as content without invalidating compatibility', () => {
    const d = edit((m) => {
      m.title = 'How far away?';
      m.learning.question = 'Is the sensor right?';
      m.variables[0]!.label = 'Distance';
      m.apparatus.setup[0]!.text = 'Clamp the board.';
      m.analysis[0]!.label = 'Typical reading';
    });
    expect(d.scopes).toEqual(['content']);
    expect(d.invalidatesCompatibility).toBe(false);
    expect(d.suggestedBump).toBe('patch');
  });

  it('classifies visual changes', () => {
    const d = edit((m) => { m.visualization.plots[0]!.title = 'Distance (mm)'; m.visualization.scene = 'tof-lattice'; });
    expect(d.scopes).toEqual(['visual']);
    expect(d.invalidatesCompatibility).toBe(false);
    expect(d.suggestedBump).toBe('minor');
  });

  it('classifies protocol, analysis and apparatus changes as invalidating', () => {
    const protocol = edit((m) => { m.acquisition.durationS = 20; });
    expect(protocol.scopes).toEqual(['protocol']);
    expect(protocol.changes[0]).toMatchObject({ path: '/acquisition/durationS', op: 'changed', before: 10, after: 20 });
    expect(protocol.invalidatesCompatibility).toBe(true);

    expect(edit((m) => { m.variables[0]!.unit = 'cm'; }).scopes).toEqual(['protocol']);
    expect(edit((m) => { m.apparatus.setup.reverse(); }).changes[0]).toMatchObject({ path: '/apparatus/setup', op: 'reordered', scope: 'protocol' });

    const analysis = edit((m) => { m.analysis[0]!.params = { trim: 0.2 }; });
    expect(analysis.changes).toMatchObject([{ path: '/analysis/summary/params/trim', scope: 'analysis' }]);
    expect(analysis.suggestedBump).toBe('major');

    const added = edit((m) => { m.analysis.push({ id: 'fit', op: 'linear_fit', inputs: { y: 'var:distance' }, params: {} }); });
    expect(added.changes).toMatchObject([{ path: '/analysis/fit', op: 'added', scope: 'analysis' }]);
    expect(edit((m) => { m.analysis.reverse(); }).changes).toEqual([]);

    const apparatus = edit((m) => { m.apparatus.requires.push({ id: 'tilt', accepts: ['imu.accel'], why: 'Angle of the ramp.' }); });
    expect(apparatus.scopes).toEqual(['apparatus']);
    expect(apparatus.invalidatesCompatibility).toBe(true);
  });

  it('reports every scope touched by a mixed edit', () => {
    const d = edit((m) => { m.title = 'X'; m.acquisition.durationS = 5; m.visualization.scene = 'pendulum'; });
    expect(d.scopes).toEqual(['protocol', 'visual', 'content']);
  });
});

describe('buildIndex', () => {
  it('produces sorted, validated LibraryEntry records', async () => {
    const a = manifestObject();
    const b = await forkManifest(a, 'Ek');
    b.title = 'A distance variant';
    const m = manifestObject();
    m.id = 'mechanics.pendulum';
    m.family = 'mechanics';
    const index = buildIndex([
      { manifest: a, packageHash: 'ha', href: 'library/a.tgpkg' },
      { manifest: b, packageHash: 'hb', href: 'library/b.tgpkg', sharing: 'school' },
      { manifest: m, packageHash: 'hm', href: 'library/m.tgpkg' },
    ]);
    expect(index.map((e) => e.id)).toEqual(['kinematics.distance-basics-ek', 'kinematics.distance-basics', 'mechanics.pendulum']);
    expect(index[1]).toEqual({
      id: 'kinematics.distance-basics', version: '1.2.0', title: 'How far is it?',
      summary: a.summary, family: 'kinematics', question: a.learning.question, mode: 'guided', durationMin: 30,
      requires: ['tof.min_distance'], validation: 'hardware-tested', hardwareTested: true, authors: ['A. Teacher'],
      license: 'CC-BY-4.0', packageHash: 'ha', href: 'library/a.tgpkg', sharing: 'public',
    });
    expect(index[0]).toMatchObject({ parent: 'kinematics.distance-basics@1.2.0', hardwareTested: false, validation: 'draft', sharing: 'school' });
    expect(() => buildIndex([{ manifest: a, packageHash: '1', href: 'x' }, { manifest: a, packageHash: '2', href: 'y' }])).toThrow(/twice/);
  });
});

describe('describePath', () => {
  it('names list items by id', () => {
    const m = manifestObject();
    expect(describePath(m, '/analysis/0/inputs/signal')).toBe("analysis step 'summary' > inputs > signal");
    expect(describePath(m, '/apparatus/setup/1/text')).toBe("apparatus > setup step 'target' > text");
    expect(describePath(m, 'content/x.md')).toBe('content/x.md');
  });
});
