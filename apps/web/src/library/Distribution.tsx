// Distribution controls for one experiment: version pin and update notice, withdrawal warning,
// publish / withdraw / new version in the shared local catalog, and forking with attribution.
import { useMemo, useState } from 'react';
import type { ExperimentManifest } from '@together/protocol';
import { installPackage, removeInstalled, type CatalogItem, type InstallSource } from './data/catalog';
import { diffManifests, forkPackage, nextVersion, repack, verifyPackage, type ManifestDiff, type QuickEdits } from './data/packages';
import { newerThan, publish, withdraw, type PublishedPackage } from './data/shared';
import { useCurrentWorkspace } from './data/workspaces';

const SOURCE_TEXT: Record<InstallSource, string> = {
  file: 'from a file',
  catalog: 'from the shared catalog',
  link: 'from a link',
  fork: 'as a fork made here',
  version: 'as a version made here',
  studio: 'from Studio',
};

export function DiffList({ diff, limit = 8 }: { diff: ManifestDiff; limit?: number }) {
  if (!diff.changes.length) return <p className="small muted" style={{ margin: 0 }}>No semantic changes.</p>;
  return (
    <div>
      <p className={`small compat ${diff.invalidatesCompatibility ? 'compat-break' : 'compat-keep'}`}>
        {diff.invalidatesCompatibility
          ? 'Earlier compatibility and hardware evidence no longer apply.'
          : 'Compatibility unchanged.'}
      </p>
      <ul className="why">
        {diff.changes.slice(0, limit).map((c, i) => <li key={i}><span className="tag">{c.scope}</span> {c.summary}</li>)}
        {diff.changes.length > limit && <li>{diff.changes.length - limit} more</li>}
      </ul>
    </div>
  );
}

function keyOf(m: ExperimentManifest) {
  return `${m.id}@${m.version}`;
}

async function installFromCatalog(p: PublishedPackage): Promise<string[] | undefined> {
  const v = await verifyPackage(p.bytes);
  if (!v.ok) return v.reasons;
  await installPackage({
    key: p.key, manifest: v.manifest, bytes: v.bytes, packageHash: v.packageHash, installedAt: new Date().toISOString(),
    fileName: `${p.key.replace('@', '-')}.tgpkg`, source: 'catalog', publisher: p.publisher.name,
  });
  return undefined;
}

/** Pin, update and withdrawal state for an installed package. Updates are never applied automatically. */
export function VersionStatus({ item, published, installedKeys }: { item: CatalogItem; published: PublishedPackage[]; installedKeys: Set<string> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[]>();
  const pkg = item.installed;
  const m = item.manifest;
  const latest = m ? newerThan(published, m.id, m.version) : undefined;
  const newer = latest && !installedKeys.has(latest.key) ? latest : undefined;
  const diff = useMemo(() => (m && newer ? diffManifests(m, newer.manifest) : undefined), [m, newer]);
  const pub = m ? published.find((p) => p.key === keyOf(m)) : undefined;
  if (!pkg || !m) return null;

  async function update() {
    if (!newer) return;
    setBusy(true);
    const reasons = await installFromCatalog(newer);
    if (reasons) setError(reasons);
    else await removeInstalled(pkg!.key);
    setBusy(false);
  }

  return (
    <section className="stack" style={{ gap: 8 }}>
      <p className="small muted" style={{ margin: 0 }}>
        Pinned to {m.version} · {pkg.publisher ? `from ${pkg.publisher}` : SOURCE_TEXT[pkg.source ?? 'file']}
      </p>
      {pub?.withdrawn && (
        <div className="notice notice-bad" role="alert">
          <strong>Withdrawn by {pub.publisher.name}:</strong> {pub.withdrawn.reason}
        </div>
      )}
      {newer && diff && (
        <div className="notice">
          <strong>Update available: {newer.manifest.version}</strong> <span className="muted small">from {newer.publisher.name}</span>
          <DiffList diff={diff} />
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" disabled={busy} onClick={() => void update()}>Update</button>
          </div>
          {error && <ul className="why reject">{error.map((r, i) => <li key={i}>{r}</li>)}</ul>}
        </div>
      )}
    </section>
  );
}

/** Publish to the shared catalog, withdraw, or publish a new version (publisher only). */
export function PublishControls({ item, published, onSelect }: { item: CatalogItem; published: PublishedPackage[]; onSelect: (key: string) => void }) {
  const ws = useCurrentWorkspace();
  const [msg, setMsg] = useState<string>();
  const [mode, setMode] = useState<'withdraw' | 'version'>();
  const [reason, setReason] = useState('');
  const pkg = item.installed;
  const m = item.manifest;
  if (!pkg || !m) return null;
  const pub = published.find((p) => p.key === keyOf(m));
  const mine = pub?.publisher.workspaceId === ws.id;

  async function doPublish() {
    try {
      await publish({ manifest: m!, bytes: pkg!.bytes, packageHash: pkg!.packageHash ?? '', publisher: { workspaceId: ws.id, name: ws.name } });
      setMsg('Published.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function doVersion(edits: QuickEdits, note: string) {
    try {
      const next = await nextVersion(m!, pkg!.bytes, ws.name, edits, note);
      await publish({ manifest: next.manifest, bytes: next.bytes, packageHash: next.packageHash, publisher: { workspaceId: ws.id, name: ws.name } });
      const key = keyOf(next.manifest);
      // The previous version stays installed and pinned until the teacher removes it.
      await installPackage({ key, manifest: next.manifest, bytes: next.bytes, packageHash: next.packageHash, installedAt: new Date().toISOString(), fileName: `${m!.id}-${next.manifest.version}.tgpkg`, source: 'version' });
      setMode(undefined);
      onSelect(`installed:${key}`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <section className="stack" style={{ gap: 8 }}>
      {!pub && (
        <div className="row">
          <button type="button" onClick={() => void doPublish()}>Publish {m.version}</button>
        </div>
      )}
      {pub && !mine && <p className="small muted" style={{ margin: 0 }}>Published by {pub.publisher.name}.</p>}
      {pub && mine && !pub.withdrawn && (
        <div className="row">
          <button type="button" onClick={() => setMode(mode === 'version' ? undefined : 'version')}>New version</button>
          <button type="button" onClick={() => setMode(mode === 'withdraw' ? undefined : 'withdraw')}>Withdraw</button>
        </div>
      )}
      {mode === 'withdraw' && (
        <form
          className="stack"
          style={{ gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            void withdraw(pub!.key, reason).then(() => setMode(undefined));
          }}
        >
          <label>
            Reason (shown to installers)
            <input value={reason} onChange={(e) => setReason(e.target.value)} required />
          </label>
          <div className="row"><button type="submit">Withdraw {m.version}</button></div>
        </form>
      )}
      {mode === 'version' && <EditForm manifest={m} submit="Publish new version" withNote onSubmit={doVersion} />}
      {msg && <p className="small" role="status">{msg}</p>}
    </section>
  );
}

function EditForm({ manifest, submit, withNote, withAuthor, onSubmit }: {
  manifest: ExperimentManifest;
  submit: string;
  withNote?: boolean;
  withAuthor?: string;
  onSubmit: (edits: QuickEdits, note: string, author: string) => void | Promise<void>;
}) {
  const [question, setQuestion] = useState(manifest.learning.question);
  const [repeats, setRepeats] = useState(manifest.acquisition.trials.repeats);
  const [note, setNote] = useState('');
  const [author, setAuthor] = useState(withAuthor ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack edit-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onSubmit({ question, repeats }, note, author.trim() || withAuthor || 'Teacher');
        setBusy(false);
      }}
    >
      {withAuthor !== undefined && (
        <label>
          Author
          <input value={author} onChange={(e) => setAuthor(e.target.value)} required />
        </label>
      )}
      <label>
        Question
        <textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} />
      </label>
      <label>
        Repeats per condition
        <input type="number" min={1} max={20} value={repeats} onChange={(e) => setRepeats(Number(e.target.value))} />
      </label>
      {withNote && (
        <label>
          What changed
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      <div className="row"><button className="btn-primary" type="submit" disabled={busy}>{submit}</button></div>
    </form>
  );
}

/** Fork into this workspace. The fork starts as a draft and credits its parent in its changelog. */
export function ForkHere({ item, onForked }: { item: CatalogItem; onForked: (key: string) => void }) {
  const ws = useCurrentWorkspace();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const m = item.manifest;
  if (!m) return null;

  async function fork(edits: QuickEdits, _note: string, author: string) {
    try {
      const bytes = item.installed?.bytes ?? (await repack(m!)).bytes;
      const f = await forkPackage(m!, bytes, author, item.installed?.publisher, edits);
      const key = keyOf(f.manifest);
      await installPackage({ key, manifest: f.manifest, bytes: f.bytes, packageHash: f.packageHash, installedAt: new Date().toISOString(), fileName: `${f.manifest.id}-${f.manifest.version}.tgpkg`, source: 'fork' });
      setOpen(false);
      onForked(`installed:${key}`);
    } catch (e) {
      const d = (e as { diagnostics?: { message: string }[] }).diagnostics;
      setError(d?.[0]?.message ?? (e as Error).message);
    }
  }

  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Fork</button>
      {open && (
        <div className="fork-panel">
          <EditForm manifest={m} submit={`Create fork in ${ws.name}`} withAuthor={ws.name} onSubmit={fork} />
          {error && <p className="small reject">{error}</p>}
        </div>
      )}
    </>
  );
}

/** The shared catalog as seen from the current workspace. */
export function SharedCatalogList({ published, installedKeys, installedIds, onSelect }: {
  published: PublishedPackage[];
  installedKeys: Set<string>;
  installedIds: Map<string, string>;
  onSelect: (key: string) => void;
}) {
  const ws = useCurrentWorkspace();
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const sorted = [...published].sort((a, b) => a.manifest.title.localeCompare(b.manifest.title) || b.publishedAt.localeCompare(a.publishedAt));
  if (!sorted.length) return <p className="small muted" style={{ margin: 0 }}>Nothing published yet.</p>;

  async function install(p: PublishedPackage) {
    const reasons = await installFromCatalog(p);
    if (reasons) setErrors((e) => ({ ...e, [p.key]: reasons }));
    else onSelect(`installed:${p.key}`);
  }

  return (
    <ul className="plain catalog-list">
      {sorted.map((p) => {
        const here = installedKeys.has(p.key);
        const pinned = installedIds.get(p.manifest.id);
        return (
          <li key={p.key}>
            <div className="row">
              <span className="grow">
                <strong>{p.manifest.title}</strong> <span className="muted">{p.manifest.version}</span>
                <span className="small muted block">
                  {p.publisher.workspaceId === ws.id ? 'You' : p.publisher.name}
                </span>
              </span>
              {here ? (
                <button type="button" onClick={() => onSelect(`installed:${p.key}`)}>Open</button>
              ) : p.withdrawn ? null : pinned ? (
                <span className="small muted">You have {pinned}</span>
              ) : (
                <button type="button" onClick={() => void install(p)}>Install</button>
              )}
            </div>
            {p.withdrawn && <p className="small reject" style={{ margin: '4px 0 0' }}>Withdrawn: {p.withdrawn.reason}</p>}
            {errors[p.key] && <ul className="why reject">{errors[p.key]!.map((r, i) => <li key={i}>{r}</li>)}</ul>}
          </li>
        );
      })}
    </ul>
  );
}
