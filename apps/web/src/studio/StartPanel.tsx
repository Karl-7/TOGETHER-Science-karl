// Three ways in: a blank experiment, a fork of a library experiment, or a description for the assistant.
import { useEffect, useState } from 'react';
import { parse } from 'yaml';
import { ExperimentManifest as ManifestSchema } from '@together/protocol';
import type { LibraryEntry } from '@together/protocol';
import { useLibrary } from '../state';
import { compiler, library } from './compat';

/** Experiment folders in this repository, for forking before the catalog is built. */
const SOURCES = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' });
const RAW = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
/** Titles read from each folder's YAML so the list shows names, not ids. */
const TITLES: Record<string, string> = Object.fromEntries(
  Object.entries(RAW).map(([k, txt]) => [k.split('/').at(-2)!, /^title:\s*(.+)$/m.exec(txt)?.[1]?.replace(/^['"]|['"]$/g, '') ?? '']).filter(([, t]) => t),
);
import { listDrafts, type StoredDraft } from './drafts';
import { blankManifest, type Manifest } from './model';

/** Reads a manifest from YAML/JSON text or a .tgpkg archive. */
export async function readManifest(data: string | Uint8Array | object): Promise<Manifest> {
  if (data instanceof Uint8Array) {
    if (!library.unpackExperiment) throw new Error('Package import is not available yet');
    const r = await library.unpackExperiment(data);
    if (!r.manifest) throw new Error(r.diagnostics?.[0]?.message ?? 'Not a valid experiment package');
    return r.manifest;
  }
  if (typeof data === 'string' && /^\s*\{/.test(data)) {
    try {
      const obj = JSON.parse(data) as { manifest?: unknown };
      data = (obj.manifest ?? obj) as object;
    } catch {
      /* not JSON; read as YAML */
    }
  }
  if (compiler.parseManifest) {
    const r = compiler.parseManifest(data);
    if (!r.manifest) throw new Error(r.diagnostics[0]?.message ?? 'Not a valid experiment');
    return r.manifest;
  }
  const r = ManifestSchema.safeParse(typeof data === 'string' ? parse(data) : data);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? 'Not a valid experiment');
  return r.data;
}

export async function fetchManifest(href: string): Promise<Manifest> {
  const url = href.startsWith('/') || href.startsWith('http') ? href : `/library/${href}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${href}`);
  return /\.tgpkg$/i.test(href) ? readManifest(new Uint8Array(await res.arrayBuffer())) : readManifest(await res.text());
}

export async function fork(m: Manifest, author: string): Promise<Manifest> {
  if (library.forkManifest) return library.forkManifest(m, author);
  const out = structuredClone(m);
  out.id = `${m.id}-variant`;
  out.version = '0.1.0';
  out.provenance = { ...out.provenance, authors: [author], parent: { id: m.id, version: m.version }, createdWith: 'studio', changelog: [] };
  out.status = { validation: 'draft', hardwareTested: [], reviewedBy: [] };
  return out;
}

export function StartPanel({ onStart, onDescribe }: { onStart: (m: Manifest) => void; onDescribe: (intent: string) => void }) {
  const lib = useLibrary();
  const [drafts] = useState<StoredDraft[]>(() => listDrafts());
  const [intent, setIntent] = useState('');
  const [error, setError] = useState<string>();

  useEffect(() => void lib.load(), [lib]);
  const loading = lib.status === 'idle' || lib.status === 'loading';
  const sourceIds = Object.keys(SOURCES).map((k) => k.split('/').at(-2)!).filter((id) => !id.startsWith('_') && !lib.entries.some((e) => e.id === id));

  async function startFromSource(id: string) {
    setError(undefined);
    try {
      const key = Object.keys(SOURCES).find((k) => k.endsWith(`/${id}/experiment.yaml`))!;
      onStart(await fork(await readManifest((await SOURCES[key]!()) as string), 'Teacher'));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function startFrom(e: LibraryEntry) {
    setError(undefined);
    try {
      onStart(await fork(await fetchManifest(e.href), 'Teacher'));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function openFile(f: File) {
    setError(undefined);
    try {
      const m = /\.tgpkg$/i.test(f.name) ? await readManifest(new Uint8Array(await f.arrayBuffer())) : await readManifest(await f.text());
      onStart(m);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="st-start">
      <section className="st-start-card">
        <h2>New</h2>
        <button type="button" className="st-primary" onClick={() => onStart(blankManifest())}>
          Start blank
        </button>
        <label className="st-file">
          <span>Open file</span>
          <input type="file" accept=".yaml,.yml,.json,.tgpkg" onChange={(e) => e.target.files?.[0] && openFile(e.target.files[0])} />
        </label>
      </section>
      <section className="st-start-card">
        <h2>From the library</h2>
        {loading && <p className="st-note">Loading the library…</p>}
        {!loading && !lib.entries.length && !sourceIds.length && <p className="st-note">No library experiments found.</p>}
        <ul className="st-entries">
          {sourceIds.map((id) => (
            <li key={id}>
              <button type="button" onClick={() => startFromSource(id)}>
                <strong>{TITLES[id] ?? id}</strong>
              </button>
            </li>
          ))}
          {lib.entries.map((e) => (
            <li key={`${e.id}@${e.version}`}>
              <button type="button" onClick={() => startFrom(e)}>
                <strong>{e.title}</strong>
                <small>{e.question}</small>
              </button>
            </li>
          ))}
        </ul>
        {drafts.length > 0 && (
          <>
            <h3>Your drafts</h3>
            <ul className="st-entries">
              {drafts.map((d) => (
                <li key={d.manifest.id}>
                  <button type="button" onClick={() => onStart(d.manifest)}>
                    <strong>{d.manifest.title}</strong>
                    <small>Saved {new Date(d.savedAt).toLocaleString()}</small>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="st-start-card">
        <h2>Describe what you want students to investigate</h2>
        <textarea rows={4} value={intent} placeholder="e.g. Does the ramp height change how fast the car arrives at the sensor?" onChange={(e) => setIntent(e.target.value)} />
        <button type="button" className="st-primary" disabled={intent.trim().length < 8} onClick={() => onDescribe(intent)}>
          Draft it
        </button>
      </section>
      {error && <p className="st-bad" role="alert">{error}</p>}
    </div>
  );
}

