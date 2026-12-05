// Importing .tgpkg packages (button or drop anywhere on the Library) and experiments Studio saved in
// this browser. verifyPackage does the checking (via unpackExperiment); nothing is installed from an
// archive that fails it, and every reason is listed.
import { useState } from 'react';
import { Upload, X } from 'lucide-react';
import type { ExperimentManifest } from '@together/protocol';
import { IconButton } from '../design';
import { installPackage } from './data/catalog';
import { repack, verifyPackage } from './data/packages';
import { listStudioPublished } from './data/studio';

export type ImportResult = { ok: true; title: string } | { ok: false; file: string; reasons: string[] };

const MAX_BYTES = 20 * 1024 * 1024;

export function useImporter(onInstalled?: (key: string) => void) {
  const [result, setResult] = useState<ImportResult>();

  async function importFile(file: File) {
    if (!file.name.toLowerCase().endsWith('.tgpkg')) return setResult({ ok: false, file: file.name, reasons: ['Only experiment packages (.tgpkg files) can be imported.'] });
    if (file.size > MAX_BYTES) return setResult({ ok: false, file: file.name, reasons: [`The file is ${(file.size / 1048576).toFixed(1)} MB; packages larger than 20 MB are refused.`] });
    const v = await verifyPackage(new Uint8Array(await file.arrayBuffer()));
    if (!v.ok) return setResult({ ok: false, file: file.name, reasons: v.reasons });
    const key = `${v.manifest.id}@${v.manifest.version}`;
    await installPackage({ key, manifest: v.manifest, bytes: v.bytes, packageHash: v.packageHash, installedAt: new Date().toISOString(), fileName: file.name, source: 'file' });
    setResult({ ok: true, title: `${v.manifest.title} ${v.manifest.version}` });
    onInstalled?.(`installed:${key}`);
  }

  async function importStudio(m: ExperimentManifest) {
    try {
      const { bytes, packageHash } = await repack(m);
      const key = `${m.id}@${m.version}`;
      await installPackage({ key, manifest: m, bytes, packageHash, installedAt: new Date().toISOString(), fileName: `${m.id}-${m.version}.tgpkg`, source: 'studio' });
      setResult({ ok: true, title: `${m.title} ${m.version}` });
      onInstalled?.(`installed:${key}`);
    } catch (e) {
      const d = (e as { diagnostics?: { message: string }[] }).diagnostics;
      setResult({ ok: false, file: m.title, reasons: d?.length ? d.map((x) => x.message) : [(e as Error).message] });
    }
  }

  return { result, importFile, importStudio, clear: () => setResult(undefined) };
}

export function ImportButton({ onFile }: { onFile: (f: File) => void }) {
  return (
    <label className="ts-btn ts-btn--secondary ts-btn--md lib-import">
      <span className="ts-btn__icon" aria-hidden="true"><Upload size={16} /></span>
      Import<span className="lib-import__more"> package</span>
      <input
        type="file"
        accept=".tgpkg"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </label>
  );
}

export function ImportNotice({ result, onDismiss }: { result?: ImportResult; onDismiss: () => void }) {
  if (!result) return null;
  return result.ok ? (
    <div className="lib-notice lib-notice--ok" role="status">
      <span>Installed {result.title}. It is pinned to this version.</span>
      <IconButton label="Dismiss" size="sm" icon={<X size={16} />} onClick={onDismiss} />
    </div>
  ) : (
    <div className="lib-notice lib-notice--bad" role="alert">
      <div>
        <strong>Not installed: {result.file}</strong>
        <ul className="lib-why">{result.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
      </div>
      <IconButton label="Dismiss" size="sm" icon={<X size={16} />} onClick={onDismiss} />
    </div>
  );
}

/** Experiments Studio saved in this browser that are not installed in this workspace yet. */
export function useStudioSaved(installedKeys: Set<string>): ExperimentManifest[] {
  return listStudioPublished().filter((m) => !installedKeys.has(`${m.id}@${m.version}`));
}
