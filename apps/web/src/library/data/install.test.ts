import { beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashManifest } from '@together/compiler';
import { packExperiment, toLibraryEntry, type PackResult } from '@together/library';
import { installBuiltIn, type InstallDeps } from './install';
import type { InstalledPackage } from './catalog';
import type { ResolvedManifest } from './manifests';

const dir = fileURLToPath(new URL('../../../../../experiments/mechanics.pendulum-period/', import.meta.url));
function files(): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const walk = (rel: string) => {
    for (const name of readdirSync(join(dir, rel))) {
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(join(dir, r)).isDirectory()) walk(r);
      else out[r] = new Uint8Array(readFileSync(join(dir, r)));
    }
  };
  walk('');
  return out;
}

let packed: PackResult;
beforeAll(async () => {
  packed = await packExperiment(files(), { packedAt: '2026-12-05T00:00:00Z' });
});

function deps(over: { bytes?: Uint8Array; entryHash?: string } = {}) {
  const store: InstalledPackage[] = [];
  const m = packed.manifest;
  const url = `/library/${m.id}-${m.version}.tgpkg`;
  const entry = toLibraryEntry({ manifest: m, packageHash: over.entryHash ?? packed.hash, href: url.slice(1) });
  const resolved: ResolvedManifest = {
    ok: true, manifest: m, identity: { id: m.id, version: m.version, manifestHash: hashManifest(m), packageHash: entry.packageHash, key: `${m.id}@${m.version}` },
    origin: 'builtin', pinned: true, rehearsalOnly: false, packageUrl: url, entry, versions: [m.version],
  };
  const offline: string[] = [];
  const d: Partial<InstallDeps> = {
    resolve: async () => resolved,
    fetch: async () => new Response((over.bytes ?? packed.archive) as BodyInit, { status: 200, headers: { 'content-type': 'application/octet-stream' } }),
    install: async (p) => void store.push(p),
    list: async () => store,
    keepOffline: async (u) => (offline.push(u), { ok: true }),
    now: () => new Date('2026-12-05T12:00:00Z'),
  };
  return { d, store, offline, resolved };
}

describe('installBuiltIn', () => {
  it('installs the exact verified archive, once, and keeps an offline copy', async () => {
    const { d, store, offline, resolved } = deps();
    const r = await installBuiltIn(resolved, d);
    expect(r).toMatchObject({ ok: true, status: 'installed', packageHash: packed.hash, offlineCopy: true });
    expect(store).toHaveLength(1);
    expect(store[0]).toMatchObject({ key: `${packed.manifest.id}@${packed.manifest.version}`, source: 'catalog', packageHash: packed.hash });
    expect(offline).toEqual([resolved.packageUrl]);
    expect(await installBuiltIn(resolved, d)).toMatchObject({ ok: true, status: 'already-installed' });
    expect(store).toHaveLength(1);
  });

  it('refuses an archive that does not match the index', async () => {
    const { d, store, resolved } = deps({ entryHash: 'f'.repeat(64) });
    expect(await installBuiltIn(resolved, d)).toMatchObject({ ok: false, code: 'hash-mismatch' });
    expect(store).toHaveLength(0);
  });

  it('refuses a damaged archive', async () => {
    const bytes = packed.archive.slice();
    const mid = Math.floor(bytes.length / 2);
    bytes[mid] = bytes[mid]! ^ 0xff;
    const { d, store, resolved } = deps({ bytes });
    const r = await installBuiltIn(resolved, d);
    expect(r.ok).toBe(false);
    expect(store).toHaveLength(0);
  });
});
