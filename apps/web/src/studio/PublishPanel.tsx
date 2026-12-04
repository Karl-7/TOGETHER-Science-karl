// Rehearse in the Lab and publish: version bump, provenance, .tgpkg export and install in this browser.
import { useState } from 'react';
import { stringify } from 'yaml';
import type { ExperimentManifest } from '@together/protocol';
import { compiler, findStateExport, library } from './compat';
import { rehearsalUrl, saveDraft } from './drafts';
import { bumpVersion, type Bump, type Manifest } from './model';
import { canPublish, type CheckState } from './useCompile';

type Scope = 'content' | 'protocol' | 'analysis' | 'visual';
const INSTALLED_KEY = 'together.library.installed';

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves to the shared library store when it offers an installer; otherwise to this browser's list. */
async function installLocally(m: ExperimentManifest, hash: string | undefined): Promise<void> {
  const fn = findStateExport<(m: ExperimentManifest, opts?: { hash?: string }) => unknown>('installExperiment');
  if (typeof fn === 'function') {
    await fn(m, { hash });
    return;
  }
  const list = JSON.parse(localStorage.getItem(INSTALLED_KEY) ?? '[]') as { manifest: ExperimentManifest }[];
  const rest = list.filter((e) => !(e.manifest.id === m.id && e.manifest.version === m.version));
  localStorage.setItem(INSTALLED_KEY, JSON.stringify([...rest, { manifest: m, hash, installedAt: new Date().toISOString() }]));
}

export function exportYaml(m: Manifest) {
  download(`${m.id}.experiment.yaml`, stringify(m), 'text/yaml');
}

export function PublishPanel({ m, state, onChange }: { m: Manifest; state: CheckState; onChange: (m: Manifest) => void }) {
  const [bump, setBump] = useState<Bump>('minor');
  const [note, setNote] = useState('');
  const [scope, setScope] = useState<Scope>('content');
  const [reviewed, setReviewed] = useState(false);
  const [reviewer, setReviewer] = useState('');
  const [msg, setMsg] = useState<string>();
  const ok = canPublish(state);
  const nextVersion = bumpVersion(m.version, bump);

  function release(): Manifest {
    const today = new Date().toISOString().slice(0, 10);
    const out: Manifest = structuredClone(m);
    out.version = nextVersion;
    out.provenance.createdWith = m.provenance.createdWith === 'hand-authored' ? 'studio' : m.provenance.createdWith;
    out.provenance.changelog = [...out.provenance.changelog, { version: nextVersion, note: note.trim() || 'Published from Studio', scope }];
    out.status.validation = reviewed ? 'teacher-reviewed' : 'compiled';
    if (reviewed) out.status.reviewedBy = [...out.status.reviewedBy, { role: 'teacher', date: today, note: reviewer.trim() || 'Reviewed in Studio' }];
    return out;
  }

  async function publish(kind: 'download' | 'install') {
    setMsg(undefined);
    const out = release();
    try {
      const yaml = stringify(out);
      if (kind === 'download') {
        if (!library.packExperiment) {
          setMsg('Downloaded as YAML instead.');
          exportYaml(out);
        } else {
          const { archive } = await library.packExperiment({ 'experiment.yaml': yaml });
          download(`${out.id}-${out.version}.tgpkg`, archive as BlobPart, 'application/octet-stream');
          setMsg(`Exported ${out.version}.`);
        }
      } else {
        const hash = compiler.hashManifest ? await compiler.hashManifest(out) : undefined;
        await installLocally(out, hash);
        setMsg(`Installed ${out.title} ${out.version} in this browser.`);
      }
      onChange(out);
    } catch (e) {
      const first = (e as { diagnostics?: { message: string }[] }).diagnostics?.[0]?.message;
      setMsg(`Publishing failed: ${first ?? (e as Error).message}`);
    }
  }

  return (
    <section className="st-panel" aria-label="Publish">
      <h4>Rehearse</h4>
      <p className="st-note">Uses rehearsal or recorded data.</p>
      <a className={ok ? 'st-button' : 'st-button st-disabled'} aria-disabled={!ok} href={ok ? rehearsalUrl(m.id) : undefined} onClick={() => ok && saveDraft(m)}>
        Rehearse in the Lab
      </a>
      <h4>Publish</h4>
      {!ok && <p className="st-bad">{state.status === 'checking' ? 'Waiting for checks…' : 'Fix the issues under Checks first.'}</p>}
      <div className="st-grid">
        <label className="st-field">
          <span>Version</span>
          <select value={bump} onChange={(e) => setBump(e.target.value as Bump)}>
            <option value="patch">{bumpVersion(m.version, 'patch')}: small fix</option>
            <option value="minor">{bumpVersion(m.version, 'minor')}: new content</option>
            <option value="major">{bumpVersion(m.version, 'major')}: changed method</option>
          </select>
        </label>
        <label className="st-field">
          <span>Kind of change</span>
          <select value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            <option value="content">Wording</option>
            <option value="protocol">Method</option>
            <option value="analysis">Analysis</option>
            <option value="visual">Display</option>
          </select>
        </label>
        <label className="st-field st-wide">
          <span>What changed</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="st-field st-wide">
          <span>Authors</span>
          <input value={m.provenance.authors.join(', ')} onChange={(e) => onChange({ ...m, provenance: { ...m.provenance, authors: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } })} />
        </label>
      </div>
      <label className="st-check">
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
        <span>I have reviewed the method, safety scope and learner text as a teacher</span>
      </label>
      {reviewed && (
        <label className="st-field st-wide">
          <span>Review note</span>
          <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
        </label>
      )}
      <div className="st-row">
        <button type="button" className="st-primary" disabled={!ok} onClick={() => publish('download')}>
          Download .tgpkg
        </button>
        <button type="button" disabled={!ok} onClick={() => publish('install')}>
          Install in this browser
        </button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
