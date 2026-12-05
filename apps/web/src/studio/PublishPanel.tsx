// Preview in the Lab, then make a local package: version, credits, .tgpkg export and install into the
// current workspace on this device. Export and install wait until the checks pass, and say why.
import { useState } from 'react';
import { stringify } from 'yaml';
import type { CompilerDiagnostic, ExperimentManifest } from '@together/protocol';
import { Button, ButtonLink, Disclosure, Field, Input, Select } from '../design';
import { useT } from '../i18n';
import { installPackage } from '../library/data/catalog';
import { labHref } from '../library/data/manifests';
import { verifyPackage } from '../library/data/packages';
import { useCurrentWorkspace } from '../library/data/workspaces';
import { library } from './compat';
import { rehearsalUrl, saveDraft } from './drafts';
import { studioMessages } from './messages';
import { bumpVersion, type Bump, type Manifest } from './model';
import { canPublish, type CheckState } from './useCompile';

type Scope = 'content' | 'protocol' | 'analysis' | 'visual';

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportYaml(m: Manifest) {
  download(`${m.id}.experiment.yaml`, stringify(m), 'text/yaml');
}

async function pack(m: ExperimentManifest): Promise<Uint8Array> {
  if (!library.packExperiment) throw new Error('packaging unavailable');
  const { archive } = await library.packExperiment({ 'experiment.yaml': stringify(m) });
  return archive;
}

export function PublishPanel({ m, state, onChange, onJump }: { m: Manifest; state: CheckState; onChange: (m: Manifest) => void; onJump: (d: CompilerDiagnostic) => void }) {
  const t = useT(studioMessages);
  const ws = useCurrentWorkspace();
  const [bump, setBump] = useState<Bump>('minor');
  const [note, setNote] = useState('');
  const [scope, setScope] = useState<Scope>('content');
  const [reviewed, setReviewed] = useState(false);
  const [reviewer, setReviewer] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean; lab?: string }>();
  const [busy, setBusy] = useState(false);
  const ok = canPublish(state);
  const errors = state.diagnostics.filter((d) => d.severity === 'error');
  const nextVersion = bumpVersion(m.version, bump);

  function release(): Manifest {
    const today = new Date().toISOString().slice(0, 10);
    const out: Manifest = structuredClone(m);
    out.version = nextVersion;
    out.provenance.createdWith = m.provenance.createdWith === 'hand-authored' ? 'studio' : m.provenance.createdWith;
    out.provenance.changelog = [...out.provenance.changelog, { version: nextVersion, note: note.trim() || t('pub.defaultNote'), scope }];
    out.status.validation = reviewed ? 'teacher-reviewed' : 'compiled';
    if (reviewed) out.status.reviewedBy = [...out.status.reviewedBy, { role: 'teacher', date: today, note: reviewer.trim() || t('pub.defaultReview') }];
    return out;
  }

  async function publish(kind: 'download' | 'install') {
    setMsg(undefined);
    setBusy(true);
    const out = release();
    try {
      const bytes = await pack(out);
      if (kind === 'download') {
        download(`${out.id}-${out.version}.tgpkg`, bytes as BlobPart, 'application/octet-stream');
        setMsg({ ok: true, text: t('pub.exported', { version: out.version }) });
      } else {
        // The same check every imported archive passes before it enters a workspace.
        const v = await verifyPackage(bytes);
        if (!v.ok) throw new Error(v.reasons[0] ?? 'invalid package');
        await installPackage({
          key: `${v.manifest.id}@${v.manifest.version}`, manifest: v.manifest, bytes: v.bytes, packageHash: v.packageHash,
          installedAt: new Date().toISOString(), fileName: `${out.id}-${out.version}.tgpkg`, source: 'studio',
        });
        setMsg({ ok: true, text: t('pub.installed', { title: out.title, version: out.version, workspace: ws.name }), lab: labHref({ id: out.id, version: out.version, from: 'installed' }) });
      }
      onChange(out);
    } catch (e) {
      const first = (e as { diagnostics?: { message: string }[] }).diagnostics?.[0]?.message;
      setMsg({ ok: false, text: t('pub.failed', { reason: first ?? (e as Error).message }) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="st-panel" aria-label={t('view.publish')}>
      <h3 className="st-group">{t('pub.previewTitle')}</h3>
      {ok ? (
        <ButtonLink to={rehearsalUrl(m.id)} onClick={() => saveDraft(m)}>{t('action.preview')}</ButtonLink>
      ) : (
        <Button disabled>{t('action.preview')}</Button>
      )}
      <p className="st-note">{t('pub.previewNote')}</p>

      <h3 className="st-group">{t('pub.packageTitle')}</h3>
      {!ok && (
        <div className="st-blocked" role="note">
          <p>{state.status === 'checking' && !errors.length ? t('pub.waiting') : state.status === 'unavailable' && !errors.length ? t('status.unavailableBody') : t('pub.blocked')}</p>
          {errors.length > 0 && (
            <ul>
              {errors.slice(0, 5).map((d, i) => (
                <li key={i}>
                  {d.message}{' '}
                  <button type="button" className="st-link" onClick={() => onJump(d)}>{t('checks.goToField')}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="st-grid">
        <Field label={t('pub.version')}>
          <Select value={bump} onChange={(e) => setBump(e.target.value as Bump)}>
            <option value="patch">{t('pub.bumpPatch', { v: bumpVersion(m.version, 'patch') })}</option>
            <option value="minor">{t('pub.bumpMinor', { v: bumpVersion(m.version, 'minor') })}</option>
            <option value="major">{t('pub.bumpMajor', { v: bumpVersion(m.version, 'major') })}</option>
          </Select>
        </Field>
        <Field label={t('pub.note')} className="st-wide">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <Disclosure summary={t('pub.details')}>
        <div className="st-grid">
          <Field label={t('pub.kind')}>
            <Select value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
              <option value="content">{t('pub.kindContent')}</option>
              <option value="protocol">{t('pub.kindProtocol')}</option>
              <option value="analysis">{t('pub.kindAnalysis')}</option>
              <option value="visual">{t('pub.kindVisual')}</option>
            </Select>
          </Field>
          <Field label={t('pub.authors')} className="st-wide">
            <Input value={m.provenance.authors.join(', ')} onChange={(e) => onChange({ ...m, provenance: { ...m.provenance, authors: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } })} />
          </Field>
        </div>
      </Disclosure>
      <label className="st-check">
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
        <span>{t('pub.reviewed')}</span>
      </label>
      {reviewed && (
        <Field label={t('pub.reviewNote')}>
          <Input value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
        </Field>
      )}
      <div className="st-actions">
        <Button variant="primary" disabled={!ok || busy} onClick={() => publish('download')}>
          {t('pub.download')}
        </Button>
        <Button disabled={!ok || busy} onClick={() => publish('install')}>
          {t('pub.install', { workspace: ws.name })}
        </Button>
      </div>
      <p className="st-note">{t('pub.localNote')}</p>
      {msg && (
        <p role="status" className={msg.ok ? 'st-ok' : 'st-bad'}>
          {msg.text} {msg.lab && <ButtonLink size="sm" variant="quiet" to={msg.lab}>{t('pub.openLab')}</ButtonLink>}
        </p>
      )}
    </section>
  );
}
