// The shared local catalog: packages that a workspace on this device has published for the other
// workspaces to install. It lives in one IndexedDB database in this browser and stands in for a
// school catalog in a two-workspace demonstration; nothing is uploaded anywhere.
import { useEffect, useState } from 'react';
import { openDB } from 'idb';
import type { ExperimentManifest } from '@together/protocol';
import { compareVersions } from './packages';

export interface Publisher { workspaceId: string; name: string }

export interface PublishedPackage {
  /** `${id}@${version}` */
  key: string;
  manifest: ExperimentManifest;
  bytes: Uint8Array;
  packageHash: string;
  publishedAt: string;
  publisher: Publisher;
  withdrawn?: { at: string; reason: string };
}

const memory = new Map<string, PublishedPackage>();
const db = () => openDB('together-shared-catalog', 1, { upgrade: (d) => d.createObjectStore('packages', { keyPath: 'key' }) });

export async function listPublished(): Promise<PublishedPackage[]> {
  try {
    return (await (await db()).getAll('packages')) as PublishedPackage[];
  } catch {
    return [...memory.values()];
  }
}

async function put(p: PublishedPackage) {
  memory.set(p.key, p);
  try {
    await (await db()).put('packages', p);
  } catch {
    /* memory only */
  }
  notify();
}

/** Publishes an exact archive. A published id@version is immutable: republishing different bytes is refused. */
export async function publish(p: Omit<PublishedPackage, 'key' | 'publishedAt'>): Promise<PublishedPackage> {
  const key = `${p.manifest.id}@${p.manifest.version}`;
  const existing = (await listPublished()).find((e) => e.key === key);
  if (existing && existing.packageHash !== p.packageHash) {
    throw new Error(`${key} is already published with different contents. Publish a new version instead.`);
  }
  if (existing) return existing;
  const entry = { ...p, key, publishedAt: new Date().toISOString() };
  await put(entry);
  return entry;
}

export async function withdraw(key: string, reason: string): Promise<void> {
  const existing = (await listPublished()).find((e) => e.key === key);
  if (existing) await put({ ...existing, withdrawn: { at: new Date().toISOString(), reason: reason.trim() || 'No reason given.' } });
}

/** Newest non-withdrawn published version of an experiment id, if it is newer than `version`. */
export function newerThan(published: PublishedPackage[], id: string, version: string): PublishedPackage | undefined {
  return published
    .filter((p) => p.manifest.id === id && !p.withdrawn && compareVersions(p.manifest.version, version) > 0)
    .sort((a, b) => compareVersions(b.manifest.version, a.manifest.version))[0];
}

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((l) => l());
}

export function useShared(): { packages: PublishedPackage[]; loading: boolean } {
  const [state, setState] = useState<{ packages: PublishedPackage[]; loading: boolean }>({ packages: [], loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  useEffect(() => {
    let live = true;
    listPublished().then((packages) => live && setState({ packages, loading: false }));
    return () => {
      live = false;
    };
  }, [tick]);
  return state;
}
