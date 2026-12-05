// Experiment catalog: the built library (/library/index.json), packages installed in the current workspace,
// and, before the catalog is built, the experiment sources in the repo.
import { useEffect, useState } from 'react';
import { parse as parseYaml } from 'yaml';
import { openDB } from 'idb';
import { ExperimentManifest, LibraryEntry } from '@together/protocol';
import { compareVersions } from '@together/library';
import { currentWorkspace, useWorkspaces, workspaceDbName } from './workspaces';
import { builtFilePath, loadBuiltInIndex, resolveManifest, type ManifestError, type ManifestRef } from './manifests';

export type Origin = 'project' | 'installed';

export interface CatalogItem {
  key: string;
  entry: LibraryEntry;
  manifest?: ExperimentManifest;
  origin: Origin;
  /** URL of the packed archive, when one exists. */
  packageUrl?: string;
  /** The workspace record, for installed items. */
  installed?: InstalledPackage;
  /** Exact reference for this item: pass it to labHref()/manifestHref() or resolveManifest(). */
  ref: ManifestRef;
  /** Why the manifest could not be loaded, when `manifest` is missing. */
  problem?: ManifestError;
}

const sources = import.meta.glob('../../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' });

export function entryFromManifest(m: ExperimentManifest, packageHash = ''): LibraryEntry {
  return {
    id: m.id,
    version: m.version,
    title: m.title,
    summary: m.summary,
    family: m.family,
    question: m.learning.question,
    mode: m.learning.mode,
    durationMin: m.learning.durationMin?.value,
    requires: m.apparatus.requires.flatMap((r) => r.accepts.slice(0, 1)),
    validation: m.status.validation,
    hardwareTested: m.status.hardwareTested.length > 0,
    authors: m.provenance.authors,
    license: m.provenance.license,
    parent: m.provenance.parent ? `${m.provenance.parent.id}@${m.provenance.parent.version}` : undefined,
    packageHash,
    href: '',
    sharing: 'public',
  };
}

/** Built library: the validated index, each manifest through the shared resolver (version-exact, hash-checked). */
async function loadBuilt(): Promise<CatalogItem[] | undefined> {
  const index = await loadBuiltInIndex();
  if (index.status !== 'ready') return undefined;
  return Promise.all(
    index.entries.map(async (entry) => {
      const ref: ManifestRef = { id: entry.id, version: entry.version, from: 'builtin' };
      const r = await resolveManifest(ref);
      const packageUrl = builtFilePath(entry, 'tgpkg');
      return {
        key: `${entry.id}@${entry.version}`, entry, origin: 'project' as const, ref,
        ...(r.ok ? { manifest: r.manifest } : { problem: r.error }),
        ...(packageUrl ? { packageUrl } : {}),
      };
    }),
  );
}

async function loadSources(): Promise<CatalogItem[]> {
  const out: CatalogItem[] = [];
  for (const [path, load] of Object.entries(sources)) {
    if (path.includes('/_template/')) continue;
    try {
      const m = ExperimentManifest.safeParse(parseYaml((await load()) as string));
      if (m.success) out.push({ key: `${m.data.id}@${m.data.version}`, entry: entryFromManifest(m.data), manifest: m.data, origin: 'project', ref: { id: m.data.id, version: m.data.version, from: 'source' } });
    } catch {
      /* unreadable source: skip */
    }
  }
  return out;
}

// ---- Installed packages (one IndexedDB database per workspace, memory fallback) -------------

/** How a package arrived in the workspace. */
export type InstallSource = 'file' | 'catalog' | 'link' | 'fork' | 'version' | 'studio';

export interface InstalledPackage {
  key: string;
  manifest: ExperimentManifest;
  bytes: Uint8Array;
  installedAt: string;
  fileName: string;
  source?: InstallSource;
  packageHash?: string;
  /** Workspace that published it to the shared catalog, when installed from there. */
  publisher?: string;
  /** Where a share link fetched it from. */
  sourceUrl?: string;
}

const memory = new Map<string, Map<string, InstalledPackage>>();
const mem = () => {
  const id = currentWorkspace().id;
  if (!memory.has(id)) memory.set(id, new Map());
  return memory.get(id)!;
};
const db = () => openDB(workspaceDbName(currentWorkspace().id), 1, { upgrade: (d) => d.createObjectStore('installed', { keyPath: 'key' }) });

export async function listInstalled(): Promise<InstalledPackage[]> {
  try {
    return (await (await db()).getAll('installed')) as InstalledPackage[];
  } catch {
    return [...mem().values()];
  }
}

export async function installPackage(pkg: InstalledPackage): Promise<void> {
  mem().set(pkg.key, pkg);
  try {
    await (await db()).put('installed', pkg);
  } catch {
    /* memory only */
  }
  invalidateCatalog();
}

export async function removeInstalled(key: string): Promise<void> {
  mem().delete(key);
  try {
    await (await db()).delete('installed', key);
  } catch {
    /* memory only */
  }
  invalidateCatalog();
}

/** A package installed in the current workspace, for spaces that open experiments by id. */
export async function findInstalledManifest(id: string, version?: string): Promise<ExperimentManifest | undefined> {
  const all = (await listInstalled()).filter((p) => p.manifest.id === id && (!version || p.manifest.version === version));
  return all.sort((a, b) => compareVersions(b.manifest.version, a.manifest.version))[0]?.manifest;
}

useWorkspaces.subscribe((s, prev) => s.currentId !== prev.currentId && invalidateCatalog());

// ---- Shared catalog hook --------------------------------------------------------------------

export interface Catalog { items: CatalogItem[]; built: boolean; loading: boolean }

let pending: Promise<Catalog> | undefined;
const listeners = new Set<() => void>();

function invalidateCatalog() {
  pending = undefined;
  listeners.forEach((l) => l());
}

/** Called whenever packages are installed or removed, or the workspace changes. Returns an unsubscribe. */
export function onCatalogChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

async function loadCatalog(): Promise<Catalog> {
  const built = await loadBuilt();
  const project = built ?? (await loadSources());
  const installed = (await listInstalled()).map<CatalogItem>((p) => ({
    key: `installed:${p.key}`,
    entry: entryFromManifest(p.manifest),
    manifest: p.manifest,
    origin: 'installed',
    installed: p,
    ref: { id: p.manifest.id, version: p.manifest.version, from: 'installed' },
    packageUrl: URL.createObjectURL(new Blob([p.bytes as BlobPart], { type: 'application/octet-stream' })),
  }));
  return { items: [...project, ...installed], built: Boolean(built), loading: false };
}

export function useCatalog(): Catalog {
  const [state, setState] = useState<Catalog>({ items: [], built: false, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  useEffect(() => {
    let live = true;
    pending ??= loadCatalog();
    pending.then((c) => live && setState(c));
    return () => {
      live = false;
    };
  }, [tick]);
  return state;
}
