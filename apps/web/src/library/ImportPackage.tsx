// Drag-and-drop .tgpkg import. @together/library's unpackExperiment does the checking; the manifest
// is re-validated against the protocol before anything is installed.
import { useState, type DragEvent } from 'react';
import { ExperimentManifest } from '@together/protocol';
import { getFn } from './data/optional';
import { installPackage } from './data/catalog';

interface Unpacked { manifest?: unknown; diagnostics?: unknown[] }
type Result = { ok: true; title: string } | { ok: false; reasons: string[] };

function describe(d: unknown): string {
  if (typeof d === 'string') return d;
  const o = d as { message?: string; code?: string; path?: string };
  return [o.code, o.message, o.path && `(${o.path})`].filter(Boolean).join(' ') || JSON.stringify(d);
}

export function ImportPackage() {
  const [over, setOver] = useState(false);
  const [result, setResult] = useState<Result>();

  async function handle(file: File) {
    const unpack = await getFn<(b: Uint8Array) => Unpacked | Promise<Unpacked>>('library', 'unpackExperiment');
    if (!unpack) return setResult({ ok: false, reasons: ['The package reader is not available in this build.'] });
    if (!file.name.endsWith('.tgpkg')) return setResult({ ok: false, reasons: [`${file.name} is not a .tgpkg package.`] });
    const bytes = new Uint8Array(await file.arrayBuffer());
    let out: Unpacked;
    try {
      out = await unpack(bytes);
    } catch (err) {
      return setResult({ ok: false, reasons: [err instanceof Error ? err.message : String(err)] });
    }
    const errors = (out.diagnostics ?? []).filter((d) => (d as { severity?: string }).severity !== 'warning' && (d as { severity?: string }).severity !== 'suggestion');
    const parsed = ExperimentManifest.safeParse(out.manifest);
    if (errors.length || !parsed.success) {
      const reasons = errors.map(describe);
      if (!parsed.success) reasons.push(...parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('/') || 'manifest'}: ${i.message}`));
      return setResult({ ok: false, reasons });
    }
    const m = parsed.data;
    await installPackage({ key: `${m.id}@${m.version}`, manifest: m, bytes, installedAt: new Date().toISOString(), fileName: file.name });
    setResult({ ok: true, title: `${m.title} ${m.version}` });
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
      {result?.ok && <p className="small" role="status">Installed {result.title} on this device.</p>}
      {result && !result.ok && (
        <div className="small reject" role="alert">
          Not installed:
          <ul className="why">{result.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
