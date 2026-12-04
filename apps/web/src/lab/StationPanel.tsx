// Station status in plain language, a readiness checklist from the compile report, connect choices and
// a Diagnostics disclosure for developer details.
import type { CompileReport, ExperimentManifest } from '@together/protocol';
import { sandboxAvailable, webSerialAvailable, type ConnectChoice } from './adapters';
import type { Station } from './useStation';

const CHOICES: { id: ConnectChoice; label: string; hint: string }[] = [
  { id: 'bridge', label: 'Local bridge', hint: 'Bridge app' },
  { id: 'serial', label: 'USB serial', hint: 'Chrome or Edge only' },
  { id: 'recorded', label: 'Recorded', hint: 'Earlier capture' },
  { id: 'rehearsal', label: 'Rehearsal', hint: 'Practice signal' },
  { id: 'sandbox', label: 'Sandbox', hint: 'Virtual station' },
];

type Check = { label: string; ok: boolean | null; text: string };

export function readiness(manifest: ExperimentManifest, report: CompileReport | null, station: Station): Check[] {
  const connected = station.choice !== null && station.state !== 'disconnected' && station.state !== 'permission-required';
  const missing = report?.diagnostics.filter((d) => d.severity === 'error' && /CAPABILITY|MODULE|CHANNEL|CONFIG/.test(d.code)) ?? [];
  const calib = report?.diagnostics.filter((d) => /CALIBRATION/.test(d.code)) ?? [];
  const minRate = Math.max(manifest.acquisition.minRateHz ?? 0, ...manifest.apparatus.requires.map((r) => r.minRateHz ?? 0));
  const fresh = station.lastSampleAt !== null && performance.now() - station.lastSampleAt < 2000;
  return [
    { label: 'Cable and permission', ok: connected ? true : station.choice ? false : null, text: connected ? 'Connected' : station.state === 'permission-required' ? 'Allow access to the port' : 'Not connected' },
    { label: 'Configuration', ok: !connected ? null : missing.length === 0, text: !connected ? 'Waiting for a station' : missing.length ? missing[0]!.message : 'Required sensor present' },
    { label: 'Calibration', ok: !connected ? null : calib.length === 0 || report?.readiness !== 'needs-calibration', text: !connected ? 'Waiting for a station' : calib.length ? calib[0]!.message : 'None needed' },
    { label: 'Signal check', ok: !connected ? null : fresh && station.rateHz >= minRate * 0.9, text: !connected ? 'Waiting for readings' : !fresh ? 'No readings arriving' : station.rateHz < minRate * 0.9 ? `${station.rateHz.toFixed(1)} readings/s; needs ${minRate}` : `${station.rateHz.toFixed(1)} readings/s` },
  ];
}

export function stationLine(station: Station): string {
  if (!station.choice) return 'No station connected';
  if (station.choice === 'rehearsal') return 'No instrument: rehearsal mode';
  if (station.choice === 'sandbox') return 'No instrument: sandbox station';
  if (station.state === 'disconnected') return station.detail || 'Connection failed';
  const fresh = station.lastSampleAt !== null && performance.now() - station.lastSampleAt < 2000;
  const what = station.choice === 'recorded' ? 'Recorded capture playing'
    : station.source === 'synthetic-fixture' ? 'Simulated sensor connected (rehearsal data)' : 'Distance sensor connected';
  return fresh ? `${what} · ${station.rateHz.toFixed(1)} readings/s` : `${what} · waiting for readings`;
}

export function StationPanel({ manifest, report, station, open, onToggle, onConnect, only }: {
  manifest: ExperimentManifest; report: CompileReport | null; station: Station; open: boolean; onToggle(open: boolean): void;
  onConnect(choice: ConnectChoice): void;
  /** Restrict the choices (drafts and demos are rehearsal-only). */
  only?: ConnectChoice[];
}) {
  const checks = readiness(manifest, report, station);
  const serial = webSerialAvailable();
  return (
    <section className="lab-card lab-station" aria-labelledby="lab-station-h">
      <div className="lab-station-head">
        <h2 id="lab-station-h" className="lab-h">Station</h2>
        <p className="lab-station-line" aria-live="polite">{stationLine(station)}</p>
      </div>
      <details open={open} onToggle={(e) => onToggle((e.target as HTMLDetailsElement).open)}>
        <summary>{station.choice ? 'Readiness' : 'Connect'}</summary>
        <ul className="lab-checks">
          {checks.map((c) => (
            <li key={c.label} data-ok={c.ok === null ? 'pending' : String(c.ok)}>
              <span className="lab-check-mark" aria-hidden="true">{c.ok === null ? '·' : c.ok ? '✓' : '✕'}</span>
              <span className="lab-check-label">{c.label}</span>
              <span className="lab-check-text">{c.ok === false && <span className="sr-only">Needs attention: </span>}{c.text}</span>
            </li>
          ))}
        </ul>
        <fieldset className="lab-choices">
          <legend className="sr-only">Connect to</legend>
          {CHOICES.filter((c) => (only ? only.includes(c.id) : c.id !== 'sandbox' || sandboxAvailable())).map((c) => {
            const disabled = c.id === 'serial' && !serial;
            return (
              <button key={c.id} type="button" className="lab-choice" aria-pressed={station.choice === c.id} disabled={disabled}
                title={disabled ? 'This browser cannot open USB serial ports' : c.hint} onClick={() => onConnect(c.id)}>
                <span>{c.label}</span>
                <small>{disabled ? 'Not in this browser' : c.hint}</small>
              </button>
            );
          })}
        </fieldset>
        <details className="lab-diag">
          <summary>Diagnostics</summary>
          <dl>
            <dt>Transport</dt><dd>{station.profile?.transport ?? '–'} ({station.fromRuntime ? 'runtime adapter' : 'built-in adapter'})</dd>
            <dt>Station state</dt><dd>{station.state}{station.detail ? ` – ${station.detail}` : ''}</dd>
            <dt>Station</dt><dd>{station.profile ? `${station.profile.label} · ${station.profile.configurationHash}` : '–'}</dd>
            <dt>Readiness</dt><dd>{report?.readiness ?? '–'} · compiler {report?.compilerVersion ?? '–'}</dd>
            <dt>Channels</dt><dd>{report ? Object.entries(report.resolvedChannels).map(([k, v]) => `${k} → ${v}`).join(', ') || 'none resolved' : '–'}</dd>
            <dt>Messages</dt>
            <dd>{report?.diagnostics.length ? <ul>{report.diagnostics.map((d, i) => <li key={i}><code>{d.severity} {d.code}</code> {d.message}</li>)}</ul> : 'None'}</dd>
          </dl>
        </details>
      </details>
    </section>
  );
}
