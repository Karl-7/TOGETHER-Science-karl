import { createHash } from 'node:crypto';
import { zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import { hashManifest } from '@together/compiler';
import {
  LIMITS, MAX_RATIO, PackageError, buildIndex, buildIndexReport, readManifest, svgProblem, bumpVersion, checkFiles, describePath, diffManifests, forkManifest,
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
    await rejects(forge(archive, (f) => { f['assets/diagram.svg'] = enc('<svg onload="fetch(1)"></svg>'); }), 'UNSAFE_SVG');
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
      license: 'CC-BY-4.0', packageHash: 'ha', manifestHash: hashManifest(a), href: 'library/a.tgpkg', sharing: 'public',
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

/** Rewrites the declared uncompressed size of `name` in the zip central directory. */
function patchDeclaredSize(archive: Uint8Array, name: string, size: number): Uint8Array {
  const out = archive.slice();
  const dv = new DataView(out.buffer);
  const want = new TextEncoder().encode(name);
  for (let p = 0; p + 46 < out.length; p++) {
    if (dv.getUint32(p, true) !== 0x02014b50) continue;
    const len = dv.getUint16(p + 28, true);
    if (len === want.length && want.every((b, i) => out[p + 46 + i] === b)) {
      dv.setUint32(p + 24, size, true);
      return out;
    }
  }
  throw new Error(`no central entry for ${name}`);
}

describe('decompression bombs', () => {
  const rejected = async (archive: Uint8Array, code: string) => {
    const u = await unpackExperiment(archive);
    expect(u.ok).toBe(false);
    expect(Object.keys(u.files)).toEqual([]);
    expect(codes(u)).toContain(code);
  };

  it('rejects a small archive that expands enormously, before inflating it', async () => {
    const { archive } = await packed();
    const bomb = forge(archive, (f) => { f['fixtures/recorded/bomb.csv'] = new Uint8Array(LIMITS.fixture - 1); });
    expect(bomb.length).toBeLessThan(LIMITS.fixture / MAX_RATIO);
    await rejected(bomb, 'COMPRESSION_BOMB');
  });

  it('checks each declared size against its kind limit before inflating', async () => {
    const { archive } = await packed();
    await rejected(forge(archive, (f) => { f['content/notes.md'] = new Uint8Array(LIMITS.content + 1).fill(0x61); }), 'FILE_TOO_LARGE');
  });

  it('never inflates past the declared size: an understated entry is cut off while streaming', async () => {
    const { archive } = await packed();
    await rejected(patchDeclaredSize(archive, 'README.md', 5), 'NOT_A_PACKAGE');
  });

  it('still packs and unpacks large, very compressible real files', async () => {
    const csv = 't,distance_mm\n' + '0.0,200\n'.repeat(40_000);
    const p = await packExperiment({ ...packageFiles(), 'fixtures/recorded/long.csv': csv });
    const u = await unpackExperiment(p.archive);
    expect(u.ok).toBe(true);
    expect(new TextDecoder().decode(u.files['fixtures/recorded/long.csv'])).toBe(csv);
  });
});

describe('svg allowlist', () => {
  const good = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><!-- ok --><defs>' +
    '<linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>' +
    '<g><rect width="10" height="10" fill="url(#g)"/><path d="M0 0L10 10"/><text x="1" y="5">L &amp; T<tspan>2</tspan></text></g></svg>';

  it('accepts plain drawings with local gradient references', () => {
    expect(svgProblem(good)).toBeNull();
  });

  it.each([
    ['slash-separated handler', '<svg/onload=alert(1)>'],
    ['mixed-case handler', '<svg onLoad = "alert(1)"></svg>'],
    ['entity-encoded javascript link', '<svg><a href="jav&#x61;script:alert(1)"><text>x</text></a></svg>'],
    ['foreignObject', '<svg><foreignObject><div/></foreignObject></svg>'],
    ['use href', '<svg><use href="#x"/></svg>'],
    ['xlink:href on an allowed element', '<svg><rect xlink:href="http://x"/></svg>'],
    ['style url()', '<svg><g style="fill:u&#114;l(http://evil/x)"/></svg>'],
    ['external url() reference', '<svg><rect fill="url(https://evil/x.svg#g)"/></svg>'],
    ['doctype with entities', '<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>'],
    ['CDATA', '<svg><text><![CDATA[<script>]]></text></svg>'],
    ['unknown entity', '<svg><rect fill="&evil;"/></svg>'],
    ['script element', '<svg><script>alert(1)</script></svg>'],
    ['image element', '<svg><image href="x.png"/></svg>'],
    ['not an svg', '<g></g>'],
  ])('rejects %s', (_name, svg) => {
    expect(svgProblem(svg)).not.toBeNull();
  });

  it('is enforced on packed assets', async () => {
    const err = await packExperiment({ ...packageFiles(), 'assets/d.svg': '<svg><use href="#a"/></svg>' }).catch((e: unknown) => e);
    expect((err as PackageError).diagnostics.map((d) => d.code)).toContain('UNSAFE_SVG');
    await expect(packExperiment({ ...packageFiles(), 'assets/d.svg': good })).resolves.toBeTruthy();
  });
});

describe('prototype-safe file maps', () => {
  it('sees a "__proto__" entry in an archive and rejects it', async () => {
    const { archive } = await packed();
    // fflate cannot zip a "__proto__" key, so zip a same-length placeholder and rename it in the headers.
    const { unzipSync } = await import('fflate');
    const zippable: Zippable = { ...unzipSync(archive), XXproto__: enc('# hidden\n') };
    const bytes = zipSync(zippable);
    const from = enc('XXproto__');
    for (let i = 0; i + from.length <= bytes.length; i++) {
      if (from.every((b, j) => bytes[i + j] === b)) bytes.set(enc('__proto__'), i);
    }
    const u = await unpackExperiment(bytes);
    expect(u.ok).toBe(false);
    expect(codes(u)).toContain('UNSAFE_PATH');
  });

  it('keeps "__proto__" as an ordinary key when reading files', () => {
    const files = toBytes({ ...packageFiles(), ['__proto__']: '# hidden\n' });
    expect(Object.keys(files)).toContain('__proto__');
    expect(codes({ diagnostics: checkFiles(files) })).toContain('UNSAFE_PATH');
  });
});

describe('yaml aliases', () => {
  it('refuses alias bombs in experiment.yaml without expanding them', () => {
    const lines = ['a0: &a0 [x, x, x, x, x, x, x, x, x, x]'];
    for (let i = 1; i < 12; i++) lines.push(`a${i}: &a${i} [${Array(10).fill(`*a${i - 1}`).join(', ')}]`);
    const bomb = 'schema: together.experiment/0.1\n' + lines.join('\n') + '\n';
    const started = Date.now();
    const r = readManifest(toBytes({ 'experiment.yaml': bomb }));
    expect(r.manifest).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('raw HTML in markdown', () => {
  it.each([
    '<img src=x onerror="alert(1)">',
    '<img/src=x/onerror=alert(1)>',
    '<p ONMOUSEOVER = "x">hi</p>',
    '<a href="data:text/html,<b>x</b>">x</a>',
  ])('rejects %s', async (html) => {
    const err = await packExperiment({ ...packageFiles(), 'content/teacher-notes.md': `# Notes\n${html}\n` }).catch((e: unknown) => e);
    expect((err as PackageError).diagnostics.map((d) => d.code)).toContain('EMBEDDED_SCRIPT');
  });

  it('allows ordinary prose that mentions the words', async () => {
    await expect(packExperiment({ ...packageFiles(), 'content/teacher-notes.md': '# Notes\nTurn the sensor on = ready. Use <kbd>Space</kbd> to start.\n' })).resolves.toBeTruthy();
  });
});

describe('hardware-tested badge must be backed', () => {
  const claim = (evidence: string) => [{ configurationHash: 'cfg', boardId: 'b', date: '2026-12-04', evidence }];
  const entry = (m: ReturnType<typeof manifestObject>, files?: Record<string, Uint8Array>) => ({ manifest: m, packageHash: 'h', href: 'x', ...(files ? { files } : {}) });

  it('needs every evidence file in the package or the repo evidence folder', () => {
    const m = manifestObject();
    m.status.hardwareTested = claim('fixtures/recorded/static.ndjson');
    expect(buildIndex([entry(m, toBytes(packageFiles()))])[0]!.hardwareTested).toBe(true);

    m.status.hardwareTested = claim('evidence/hardware/run.json');
    const report = buildIndexReport([entry(m, toBytes(packageFiles()))], { repoEvidenceExists: () => false });
    expect(report.entries[0]!.hardwareTested).toBe(false);
    expect(report.warnings.map((w) => w.code)).toEqual(['BADGE_NOT_SHOWN']);
    expect(buildIndex([entry(m, toBytes(packageFiles()))], { repoEvidenceExists: (p) => p === 'evidence/hardware/run.json' })[0]!.hardwareTested).toBe(true);
  });

  it('drops the badge of a folder-copied fork that kept its parent claims', async () => {
    const parent = manifestObject();
    parent.status.hardwareTested = claim('evidence/hardware/run.json');
    const copy = manifestObject();
    copy.id = 'kinematics.distance-basics-copy';
    copy.status.hardwareTested = claim('evidence/hardware/run.json');
    const ok = { repoEvidenceExists: () => true };

    copy.provenance.parent = { id: parent.id, version: parent.version };
    let r = buildIndexReport([entry(parent), entry(copy)], ok);
    expect(r.entries.find((e) => e.id === copy.id)!.hardwareTested).toBe(false);
    expect(r.entries.find((e) => e.id === parent.id)!.hardwareTested).toBe(true);

    copy.provenance.parent = { id: parent.id, version: parent.version, hash: hashManifest(parent) };
    r = buildIndexReport([entry(parent), entry(copy)], ok);
    expect(r.entries.find((e) => e.id === copy.id)!.hardwareTested).toBe(false);
    expect(r.warnings[0]!.message).toMatch(/copied/);

    copy.provenance.parent = { id: parent.id, version: parent.version, hash: 'not-the-parent' };
    expect(buildIndex([entry(parent), entry(copy)], ok).find((e) => e.id === copy.id)!.hardwareTested).toBe(false);
  });

  it('keeps the badge of a fork that was tested on its own, with a matching parent hash', async () => {
    const parent = manifestObject();
    const fork = await forkManifest(parent, 'Ek');
    fork.status.hardwareTested = [{ configurationHash: 'cfg-2', boardId: 'b2', date: '2026-12-05', evidence: 'evidence/hardware/fork.json' }];
    const index = buildIndex([entry(parent), entry(fork)], { repoEvidenceExists: () => true });
    expect(index.find((e) => e.id === fork.id)!.hardwareTested).toBe(true);
  });
});

describe('inflation is bounded by real output bytes', () => {
  /** Offset of an entry's central directory record. */
  const central = (z: Uint8Array, name: string): number => {
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
    for (let i = 0; i + 46 < z.length; i++) {
      if (dv.getUint32(i, true) !== 0x02014b50) continue;
      const len = dv.getUint16(i + 28, true);
      if (new TextDecoder().decode(z.subarray(i + 46, i + 46 + len)) === name) return i;
    }
    throw new Error(`no central record for ${name}`);
  };

  it('an entry that understates its size inside every pre-check is cut off while streaming', async () => {
    const { archive } = await packed();
    // 6 MiB of zeros deflates to a few KiB: within the stored-size bound and the ratio check for a declared 256 KiB.
    const big = forge(archive, (f) => { f['fixtures/synthetic-zeros.csv'] = new Uint8Array(6 * 1024 * 1024).fill(0x30); });
    const z = big.slice();
    const rec = central(z, 'fixtures/synthetic-zeros.csv');
    const dv = new DataView(z.buffer);
    const compressed = dv.getUint32(rec + 20, true);
    const declared = 256 * 1024;
    expect(compressed * MAX_RATIO).toBeGreaterThan(declared); // passes the ratio check
    dv.setUint32(rec + 24, declared, true);
    const t0 = performance.now();
    const u = await unpackExperiment(z);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(u.ok).toBe(false);
    expect(u.files).toEqual({});
    expect(codes(u)).toContain('NOT_A_PACKAGE');
    expect(u.diagnostics.map((d) => d.message).join(' ')).toMatch(/beyond its declared size/);
  });

  it('compressed data larger than the declared size could need is refused before inflating', async () => {
    const { archive } = await packed();
    // Text that hardly compresses, so its compressed size is far above anything 10 bytes could need.
    let text = '';
    let x = 12345;
    for (let i = 0; i < 20000; i++) { x = (x * 1103515245 + 12345) % 2147483648; text += String.fromCharCode(97 + (x % 26)); }
    const z = forge(archive, (f) => { f['content/noise.md'] = enc(text); }).slice();
    const rec = central(z, 'content/noise.md');
    new DataView(z.buffer).setUint32(rec + 24, 10, true);
    const u = await unpackExperiment(z);
    expect(u.ok).toBe(false);
    expect(codes(u)).toContain('COMPRESSION_BOMB');
  });

  it('svg entities that are inherited object names are unknown', () => {
    for (const ent of ['&constructor;', '&toString;', '&__proto__;', '&hasOwnProperty;']) {
      expect(svgProblem(`<svg xmlns="http://www.w3.org/2000/svg"><text x="${ent}">a</text></svg>`)).toMatch(/entity/);
    }
    expect(svgProblem('<svg xmlns="http://www.w3.org/2000/svg"><text x="1">a &amp; b</text></svg>')).toBeNull();
  });
});
