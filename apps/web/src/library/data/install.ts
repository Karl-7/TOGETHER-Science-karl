// Installing a built-in library package into the current workspace: the exact archive the index lists,
// verified (paths, sizes, types, checksums, schema) and checked against the index's package hash and
// manifest hash before anything is stored. An installed package opens with no network.
import { hashManifest } from '@together/compiler';
import { LIMITS } from '@together/library';
import { installPackage, listInstalled } from './catalog';
import { resolveManifest, type ManifestRef, type ResolvedManifest } from './manifests';
import { verifyPackage } from './packages';
import { ensurePackageOffline } from '../../offline/packages';

export type InstallBuiltInResult =
  | { ok: true; status: 'installed' | 'already-installed'; key: string; packageHash: string; offlineCopy: boolean }
  | { ok: false; code: 'not-found' | 'not-builtin' | 'download-failed' | 'too-large' | 'rejected' | 'hash-mismatch'; reason: string };

export interface InstallDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  resolve: (ref: ManifestRef) => Promise<Awaited<ReturnType<typeof resolveManifest>>>;
  install: typeof installPackage;
  list: typeof listInstalled;
  keepOffline: (url: string) => Promise<{ ok: boolean }>;
  now: () => Date;
}

const defaults: InstallDeps = {
  fetch: (url, init) => fetch(url, init),
  resolve: resolveManifest,
  install: installPackage,
  list: listInstalled,
  keepOffline: ensurePackageOffline,
  now: () => new Date(),
};

/** Installs the exact built-in version a reference (or resolved manifest) names into the current workspace. */
export async function installBuiltIn(target: ManifestRef | ResolvedManifest, deps: Partial<InstallDeps> = {}): Promise<InstallBuiltInResult> {
  const d = { ...defaults, ...deps };
  const ref: ManifestRef = 'ok' in target ? { id: target.identity.id, version: target.identity.version, from: 'builtin' } : { ...target, from: 'builtin' };
  const r = await d.resolve(ref);
  if (!r.ok) return { ok: false, code: 'not-found', reason: r.error.message };
  if (r.origin !== 'builtin' || !r.entry || !r.packageUrl) return { ok: false, code: 'not-builtin', reason: 'Only packages from the built library can be installed this way.' };
  const key = `${r.identity.id}@${r.identity.version}`;

  const existing = (await d.list()).find((p) => p.key === key);
  if (existing && existing.packageHash === r.entry.packageHash) {
    const offline = await d.keepOffline(r.packageUrl).catch(() => ({ ok: false }));
    return { ok: true, status: 'already-installed', key, packageHash: r.entry.packageHash, offlineCopy: offline.ok };
  }

  let bytes: Uint8Array;
  try {
    const res = await d.fetch(r.packageUrl, { cache: 'no-cache' });
    if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return { ok: false, code: 'download-failed', reason: `The package could not be downloaded (HTTP ${res.status}).` };
    if (Number(res.headers.get('content-length') ?? '0') > LIMITS.total + LIMITS.meta) return { ok: false, code: 'too-large', reason: 'The package is larger than packages may be.' };
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    return { ok: false, code: 'download-failed', reason: `The package could not be downloaded (${e instanceof Error ? e.message : String(e)}).` };
  }
  if (bytes.length > LIMITS.total + LIMITS.meta) return { ok: false, code: 'too-large', reason: 'The package is larger than packages may be.' };

  const v = await verifyPackage(bytes);
  if (!v.ok) return { ok: false, code: 'rejected', reason: v.reasons[0] ?? 'The package failed its checks.' };
  if (v.manifest.id !== r.identity.id || v.manifest.version !== r.identity.version) {
    return { ok: false, code: 'hash-mismatch', reason: `The downloaded package is ${v.manifest.id}@${v.manifest.version}, not ${key}.` };
  }
  if (v.packageHash !== r.entry.packageHash || hashManifest(v.manifest) !== r.identity.manifestHash) {
    return { ok: false, code: 'hash-mismatch', reason: 'The downloaded package does not match the library index. Reload the page and try again.' };
  }
  if (existing && existing.packageHash !== v.packageHash) {
    return { ok: false, code: 'hash-mismatch', reason: `${key} is already installed with different contents. A version cannot change once installed.` };
  }

  await d.install({ key, manifest: v.manifest, bytes, packageHash: v.packageHash, installedAt: d.now().toISOString(), fileName: `${r.identity.id}-${r.identity.version}.tgpkg`, source: 'catalog' });
  const offline = await d.keepOffline(r.packageUrl).catch(() => ({ ok: false }));
  return { ok: true, status: 'installed', key, packageHash: v.packageHash, offlineCopy: offline.ok };
}
