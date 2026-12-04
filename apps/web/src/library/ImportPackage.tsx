// Drag-and-drop .tgpkg import, plus experiments Studio saved in this browser. unpackExperiment does
// the checking (via verifyPackage); nothing is installed from an archive that fails it.
import { useState, type DragEvent } from 'react';
import { installPackage } from './data/catalog';
import { repack, verifyPackage } from './data/packages';
import { listStudioPublished } from './data/studio';

type Result = { ok: true; title: string } | { ok: false; reasons: string[] };

export function ImportPackage({ installedKeys, onInstalled }: { installedKeys: Set<string>; onInstalled?: (key: string) => void }) {
  const [over, setOver] = useState(false);
  const [result, setResult] = useState<Result>();
  const studio = listStudioPublished().filter((m) => !installedKeys.has(`${m.id}@${m.version}`));

  async function handle(file: File) {
    if (!file.name.endsWith('.tgpkg')) return setResult({ ok: false, reasons: [`${file.name} is not a .tgpkg package.`] });
    const v = await verifyPackage(new Uint8Array(await file.arrayBuffer()));
    if (!v.ok) return setResult({ ok: false, reasons: v.reasons });
    const key = `${v.manifest.id}@${v.manifest.version}`;
    await installPackage({ key, manifest: v.manifest, bytes: v.bytes, packageHash: v.packageHash, installedAt: new Date().toISOString(), fileName: file.name, source: 'file' });
    setResult({ ok: true, title: `${v.manifest.title} ${v.manifest.version}` });
    onInstalled?.(`installed:${key}`);
  }

  async function fromStudio(i: number) {
    const m = studio[i]!;
    try {
      const { bytes, packageHash } = await repack(m);
      const key = `${m.id}@${m.version}`;
      await installPackage({ key, manifest: m, bytes, packageHash, installedAt: new Date().toISOString(), fileName: `${m.id}-${m.version}.tgpkg`, source: 'studio' });
      setResult({ ok: true, title: `${m.title} ${m.version}` });
      onInstalled?.(`installed:${key}`);
    } catch (e) {
      const d = (e as { diagnostics?: { message: string }[] }).diagnostics;
      setResult({ ok: false, reasons: d?.length ? d.map((x) => x.message) : [(e as Error).message] });
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void handle(f);
  };

  return (
    <div className="stack">
      <div
        className={`drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        Drop a .tgpkg here or{' '}
        <label className="check" style={{ display: 'inline-flex', color: 'var(--sp-accent)', cursor: 'pointer' }}>
          choose a file
          <input type="file" accept=".tgpkg" hidden onChange={(e) => e.target.files?.[0] && void handle(e.target.files[0])} />
        </label>
      </div>
      {studio.length > 0 && (
        <div>
          <h3>Saved in Studio</h3>
          <ul className="plain">
            {studio.map((m, i) => (
              <li key={`${m.id}@${m.version}`} className="row">
                <span className="grow">{m.title} <span className="muted">{m.version}</span></span>
                <button type="button" onClick={() => void fromStudio(i)}>Add</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {result?.ok && <p className="small" role="status">Installed {result.title}.</p>}
      {result && !result.ok && (
        <div className="small reject" role="alert">
          Not installed:
          <ul className="why">{result.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
