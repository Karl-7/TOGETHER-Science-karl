// Three ways in: a blank experiment, a fork of a library experiment, or a description for the assistant.
import { useEffect, useState } from 'react';
import { parse } from 'yaml';
import { ExperimentManifest as ManifestSchema } from '@together/protocol';
import type { LibraryEntry } from '@together/protocol';
import { Button, Field, TextArea } from '../design';
import { useT } from '../i18n';
import { useLibrary } from '../state';
import { compiler, library } from './compat';
import { studioMessages } from './messages';

/** Experiment folders in this repository, for forking before the catalog is built. */
const SOURCES = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' });
const RAW = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
/** Titles read from each folder's YAML so the list shows names, not ids. */
const TITLES: Record<string, string> = Object.fromEntries(
  Object.entries(RAW).map(([k, txt]) => [k.split('/').at(-2)!, /^title:\s*(.+)$/m.exec(txt)?.[1]?.replace(/^['"]|['"]$/g, '') ?? '']).filter(([, t]) => t),
);
import { listDrafts, uniqueDraftId, type StoredDraft } from './drafts';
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
  const out = library.forkManifest ? await library.forkManifest(m, author) : forkLocal(m, author);
  // A second fork of the same experiment gets its own id, so it never overwrites the first draft.
  return { ...out, id: uniqueDraftId(out.id) };
}

function forkLocal(m: Manifest, author: string): Manifest {
  const out = structuredClone(m);
  out.id = `${m.id}-variant`;
  out.version = '0.1.0';
  out.provenance = { ...out.provenance, authors: [author], parent: { id: m.id, version: m.version }, createdWith: 'studio', changelog: [] };
  out.status = { validation: 'draft', hardwareTested: [], reviewedBy: [] };
  return out;
}

export function StartPanel({ onStart, onDescribe }: { onStart: (m: Manifest, note?: string) => void; onDescribe: (intent: string) => void }) {
  const t = useT(studioMessages);
  const lib = useLibrary();
  const [drafts] = useState<StoredDraft[]>(() => listDrafts());
  const [intent, setIntent] = useState('');
  const [error, setError] = useState<string>();

  useEffect(() => void lib.load(), [lib]);
  const loading = lib.status === 'idle' || lib.status === 'loading';
  const sourceIds = Object.keys(SOURCES).map((k) => k.split('/').at(-2)!).filter((id) => !id.startsWith('_') && !lib.entries.some((e) => e.id === id));

  async function run(fn: () => Promise<void>) {
    setError(undefined);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const startFromSource = (id: string) => run(async () => {
    const key = Object.keys(SOURCES).find((k) => k.endsWith(`/${id}/experiment.yaml`))!;
    onStart(await fork(await readManifest((await SOURCES[key]!()) as string), 'Teacher'));
  });

  const startFrom = (e: LibraryEntry) => run(async () => onStart(await fork(await fetchManifest(e.href), 'Teacher')));

  const openFile = (f: File) => run(async () => {
    const m = /\.tgpkg$/i.test(f.name) ? await readManifest(new Uint8Array(await f.arrayBuffer())) : await readManifest(await f.text());
    // Opening a file never overwrites a different draft that happens to share its id.
    const id = uniqueDraftId(m.id, m);
    onStart(id === m.id ? m : { ...m, id }, id === m.id ? undefined : t('draft.renamed', { id }));
  });

  return (
    <div className="st-start">
      <section className="st-start-main" aria-labelledby="st-new">
        <h2 id="st-new">{t('start.new')}</h2>
        <p className="st-note">{t('start.newBody')}</p>
        <div className="st-actions">
          <Button variant="primary" onClick={() => onStart(blankManifest())}>{t('start.blank')}</Button>
          <label className="st-file ts-btn ts-btn--secondary ts-btn--md">
            <span>{t('start.open')}</span>
            <input className="sr-only" type="file" accept=".yaml,.yml,.json,.tgpkg" onChange={(e) => e.target.files?.[0] && openFile(e.target.files[0])} />
          </label>
        </div>
        {error && <p className="st-bad" role="alert">{error}</p>}
        <Field label={t('start.describe')} hint={t('start.describeHint')}>
          <TextArea rows={3} value={intent} placeholder={t('assist.placeholder')} onChange={(e) => setIntent(e.target.value)} />
        </Field>
        <div>
          <Button disabled={intent.trim().length < 8} onClick={() => onDescribe(intent)}>{t('start.draftIt')}</Button>
        </div>
      </section>
      {drafts.length > 0 && (
        <section aria-labelledby="st-drafts">
          <h2 id="st-drafts">{t('start.drafts')}</h2>
          <ul className="st-entries">
            {drafts.map((d) => (
              <li key={d.manifest.id}>
                <button type="button" onClick={() => onStart(d.manifest)}>
                  <strong>{d.manifest.title}</strong>
                  <small>{t('start.savedAt', { time: new Date(d.savedAt).toLocaleString() })}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="st-lib">
        <h2 id="st-lib">{t('start.fromLibrary')}</h2>
        {loading && !sourceIds.length && <p className="st-note">{t('start.loading')}</p>}
        {!loading && !lib.entries.length && !sourceIds.length && <p className="st-note">{t('start.none')}</p>}
        <ul className="st-entries">
          {sourceIds.map((id) => (
            <li key={id}>
              <button type="button" onClick={() => void startFromSource(id)}>
                <strong>{TITLES[id] ?? id}</strong>
              </button>
            </li>
          ))}
          {lib.entries.map((e) => (
            <li key={`${e.id}@${e.version}`}>
              <button type="button" onClick={() => void startFrom(e)}>
                <strong>{e.title}</strong>
                <small>{e.question}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
