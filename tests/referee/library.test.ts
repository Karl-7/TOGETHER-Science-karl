/**
 * Referee: package security. Each hostile archive is built from a genuinely valid package with exactly
 * one attack applied and the metadata recomputed independently (node:crypto), so the attack is the only
 * thing wrong with it.
 */
import { describe, expect, it, beforeAll } from 'vitest';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, zipSync, type Zippable } from 'fflate';
import { forkManifest, packExperiment, unpackExperiment, toLibraryEntry } from '@together/library';
import { HERO, ROOT, loadExperiment, raw, reparse } from './helpers';

type Files = Record<string, Uint8Array>;
const enc = new TextEncoder();
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

function heroFiles(): Files {
  const base = join(ROOT, 'experiments', HERO);
  const out: Files = {};
  const walk = (rel: string) => {
    for (const name of readdirSync(join(base, rel))) {
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(join(base, r)).isDirectory()) walk(r);
      else out[r] = new Uint8Array(readFileSync(join(base, r)));
    }
  };
  walk('');
  return out;
}

let genuine: Uint8Array;
let meta: any;

beforeAll(async () => {
  const packed = await packExperiment(heroFiles(), { packedAt: '2026-12-04T00:00:00Z' });
  genuine = packed.archive;
  meta = packed.meta;
});

/** Re-zip `files` with a metadata file whose checksums are recomputed here; `opts` sets per-entry zip attributes. */
function rebuild(files: Files, opts: { attrs?: Record<string, number>; metaPatch?: (m: any) => void; skipMetaFor?: string[] } = {}): Uint8Array {
  const entries = Object.keys(files).filter((p) => !(opts.skipMetaFor ?? []).includes(p)).sort().map((path) => ({
    path, size: files[path]!.length, sha256: sha(files[path]!),
    kind: meta.files.find((f: any) => f.path === path)?.kind ?? 'content',
  }));
  const lines = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map((e) => `${e.path}\0${e.sha256}\n`).join('');
  const m = { ...structuredClone(meta), files: entries, packageHash: sha(enc.encode(lines)) };
  opts.metaPatch?.(m);
  const z: Zippable = { 'together-package.json': enc.encode(JSON.stringify(m)) };
  for (const [p, b] of Object.entries(files)) {
    const a = opts.attrs?.[p];
    z[p] = a !== undefined ? [b, { attrs: a, os: 3 } as any] : b;
  }
  return zipSync(z);
}

function contents(): Files {
  const all = unzipSync(genuine);
  delete all['together-package.json'];
  return all;
}

async function expectRejected(bytes: Uint8Array, codes: string[]) {
  const r = await unpackExperiment(bytes);
  expect(r.ok).toBe(false);
  expect(r.manifest).toBeUndefined();
  expect(Object.keys(r.files)).toEqual([]);
  const got = r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
  expect(got.some((c) => codes.includes(c)), `wanted ${codes.join('|')}, got ${got.join(',')}`).toBe(true);
  return r;
}

describe('control', () => {
  it('the genuine package and an independently re-zipped copy both install', async () => {
    expect((await unpackExperiment(genuine)).ok).toBe(true);
    const r = await unpackExperiment(rebuild(contents()));
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.manifest?.id).toBe(HERO);
  });
});

describe('hostile archives are rejected and return no files', () => {
  it('path traversal ../evil', async () => {
    await expectRejected(rebuild({ ...contents(), '../evil.md': enc.encode('x') }), ['UNSAFE_PATH']);
  });
  it('nested traversal content/../../evil.md', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/../../evil.md': enc.encode('x') }), ['UNSAFE_PATH']);
  });
  it('absolute path /etc/evil.md', async () => {
    await expectRejected(rebuild({ ...contents(), '/etc/evil.md': enc.encode('x') }), ['UNSAFE_PATH']);
  });
  it('drive-letter path C:/evil.md', async () => {
    await expectRejected(rebuild({ ...contents(), 'C:/evil.md': enc.encode('x') }), ['UNSAFE_PATH']);
  });
  it('a .js file', async () => {
    await expectRejected(rebuild({ ...contents(), 'assets/run.js': enc.encode('alert(1)') }), ['DISALLOWED_TYPE', 'UNEXPECTED_FILE']);
  });
  it('a .JS file in content with upper-case extension', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/run.JS': enc.encode('alert(1)') }), ['DISALLOWED_TYPE', 'UNEXPECTED_FILE']);
  });
  it('<script> in markdown', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/student.md': enc.encode('# Hi\n<script>alert(1)</script>\n') }), ['EMBEDDED_SCRIPT']);
  });
  it('<SCRIPT > with odd case/spacing in markdown', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/student.md': enc.encode('# Hi\n< SCRIPT src=x></script>\n') }), ['EMBEDDED_SCRIPT']);
  });
  it('an inline event handler in markdown (<img onerror=...>)', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/student.md': enc.encode('# Hi\n<img src=x onerror="alert(1)">\n') }), ['EMBEDDED_SCRIPT']);
  });
  it('a javascript: link in markdown', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/student.md': enc.encode('[click](JavaScript:alert(1))') }), ['EMBEDDED_SCRIPT']);
  });
  it('checksum tamper: a file changed after packing, metadata left as packed', async () => {
    const files = contents();
    const z: Zippable = { 'together-package.json': enc.encode(JSON.stringify(meta)) };
    for (const [p, b] of Object.entries(files)) z[p] = b;
    z['content/student.md'] = enc.encode('tampered');
    await expectRejected(zipSync(z), ['CHECKSUM_MISMATCH']);
  });
  it('checksum tamper: manifest edited, file list rehashed but manifestHash kept', async () => {
    const files = contents();
    files['experiment.yaml'] = enc.encode(new TextDecoder().decode(files['experiment.yaml']).replace('minRateHz: 8\n  missingData', 'minRateHz: 9\n  missingData'));
    await expectRejected(rebuild(files), ['CHECKSUM_MISMATCH']);
  });
  it('an extra file not listed in the metadata', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/extra.md': enc.encode('# extra') }, { skipMetaFor: ['content/extra.md'] }), ['UNLISTED_FILE']);
  });
  it('an oversized content file (> 512 KiB)', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/big.md': enc.encode('a'.repeat(600 * 1024)) }), ['FILE_TOO_LARGE']);
  });
  it('an oversized fixture (> 8 MiB)', async () => {
    await expectRejected(rebuild({ ...contents(), 'fixtures/synthetic-huge.ndjson': enc.encode('{}\n'.repeat(3 * 1024 * 1024)) }), ['FILE_TOO_LARGE']);
  });
  it('an unsupported manifest schema version', async () => {
    const files = contents();
    files['experiment.yaml'] = enc.encode(new TextDecoder().decode(files['experiment.yaml']).replace('together.experiment/0.1', 'together.experiment/9.0'));
    await expectRejected(rebuild(files), ['UNSUPPORTED_SCHEMA']);
  });
  it('an unsupported package format version', async () => {
    await expectRejected(rebuild(contents(), { metaPatch: (m) => { m.formatVersion = 2; } }), ['UNSUPPORTED_FORMAT_VERSION']);
  });
  it('a symbolic link entry', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/link.md': enc.encode('/etc/passwd') }, { attrs: { 'content/link.md': (0o120777 << 16) >>> 0 } }), ['SYMLINK']);
  });
  it('an entry marked executable', async () => {
    await expectRejected(rebuild({ ...contents(), 'content/x.md': enc.encode('# x') }, { attrs: { 'content/x.md': (0o100755 << 16) >>> 0 } }), ['EXECUTABLE_CONTENT']);
  });
  it('a Windows executable disguised as a fixture', async () => {
    const mz = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]);
    await expectRejected(rebuild({ ...contents(), 'fixtures/recorded-run.ndjson': mz }), ['EXECUTABLE_CONTENT']);
  });
  it('an SVG asset with an onload handler', async () => {
    await expectRejected(rebuild({ ...contents(), 'assets/pic.svg': enc.encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>') }), ['EMBEDDED_SCRIPT', 'UNSAFE_SVG']);
  });
  it('a fixture that does not say whether it is recorded or synthetic', async () => {
    await expectRejected(rebuild({ ...contents(), 'fixtures/run1.ndjson': enc.encode('{}\n') }), ['FIXTURE_UNLABELLED']);
  });
  it('not a zip at all', async () => {
    await expectRejected(enc.encode('hello world, definitely not a zip file at all......'), ['NOT_A_PACKAGE']);
  });
});

describe('forks start their own evidence', () => {
  const tested = () => {
    const m = raw(loadExperiment(HERO));
    m.status = { validation: 'hardware-tested', hardwareTested: [{ configurationHash: 'cfg-1', boardId: 'b', date: '2026-12-04', evidence: 'evidence/hardware/x.json' }], reviewedBy: [{ role: 'teacher', date: '2026-12-04', note: 'ok' }] };
    return reparse(m);
  };

  it('forkManifest never inherits hardware-tested or review status (both modes)', async () => {
    for (const mode of ['id', 'version'] as const) {
      const f = await forkManifest(tested(), 'Ms. Ek', { mode });
      expect(f.status.hardwareTested).toEqual([]);
      expect(f.status.reviewedBy).toEqual([]);
      expect(f.status.validation).toBe('draft');
      expect(f.provenance.parent?.id).toBe(HERO);
      expect(toLibraryEntry({ manifest: f, packageHash: 'x', href: 'x' } as any).hardwareTested).toBe(false);
    }
  });

  it('the parent keeps its badge (control)', () => {
    expect(toLibraryEntry({ manifest: tested(), packageHash: 'x', href: 'x' } as any).hardwareTested).toBe(true);
  });

  it('a hand-made fork (parent set, status copied verbatim from the parent) does not show the badge', () => {
    const m = raw(tested());
    m.id = `${HERO}-copy`;
    m.provenance.parent = { id: HERO, version: '0.1.0' };
    expect(toLibraryEntry({ manifest: reparse(m), packageHash: 'x', href: 'x' } as any).hardwareTested).toBe(false);
  });
});
