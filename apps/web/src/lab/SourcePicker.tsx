// Where the readings come from: instrument (bridge), USB cable, recorded file, rehearsal or sandbox.
// Unsupported choices say why and what to use instead. Developer detail sits in a disclosure.
import { useRef, useState } from 'react';
import { Cable, CircleDashed, FileUp, Radio, Shapes } from 'lucide-react';
import type { CompileReport, ExperimentManifest } from '@together/protocol';
import { bundledCaptures, bundledCapture, sandboxAvailable, SERIAL_UNSUPPORTED, webSerialAvailable, type ConnectChoice, type ConnectOptions } from './adapters';
import { useLabT } from './parts';
import type { Station } from './useStation';

const ICON: Record<ConnectChoice, JSX.Element> = {
  bridge: <Radio size={20} aria-hidden="true" />,
  serial: <Cable size={20} aria-hidden="true" />,
  recorded: <FileUp size={20} aria-hidden="true" />,
  rehearsal: <CircleDashed size={20} aria-hidden="true" />,
  sandbox: <Shapes size={20} aria-hidden="true" />,
};

const ORDER: ConnectChoice[] = ['bridge', 'serial', 'recorded', 'rehearsal', 'sandbox'];

/** Plain-language reason for a failed connection. */
export function failureText(choice: ConnectChoice | null, error: string, bridgeFailed: string): string {
  if (!error) return choice === 'recorded' ? 'This file has no readings this experiment can use.' : 'The source closed before any reading arrived.';
  if (choice === 'bridge' && /not reachable|No hello|not available/i.test(error)) return bridgeFailed;
  if (choice === 'serial' && /No port selected|NotFoundError|cancel/i.test(error)) return 'No port was chosen. Plug in the board and choose its port.';
  return error;
}

export function SourcePicker({ station, report, onConnect, only, idPrefix = 'src' }: {
  manifest: ExperimentManifest; report: CompileReport | null; station: Station;
  onConnect(choice: ConnectChoice, extra?: Partial<ConnectOptions>): void;
  only?: ConnectChoice[];
  idPrefix?: string;
}) {
  const t = useLabT();
  const serial = webSerialAvailable();
  const file = useRef<HTMLInputElement>(null);
  const [recordedOpen, setRecordedOpen] = useState(station.choice === 'recorded');
  const [fileError, setFileError] = useState('');
  const choices = ORDER.filter((c) => (only ? only.includes(c) : c !== 'sandbox' || sandboxAvailable()));
  const failed = station.link === 'failed' ? failureText(station.choice, station.error, t('source.bridgeFailed')) : '';

  const pickFile = async (f: File | undefined) => {
    setFileError('');
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setFileError('This file is too large to replay here (limit 20 MB).'); return; }
    const text = await f.text();
    onConnect('recorded', { recordedText: text, recordedName: f.name });
  };

  return (
    <div className="lab-picker">
      {only && <p className="lab-muted">{t('source.onlyRehearsal')}</p>}
      <ul className="lab-picker-list" role="list">
        {choices.map((c) => {
          const unsupported = c === 'serial' && !serial;
          const active = station.choice === c;
          return (
            <li key={c}>
              <button
                type="button" className="lab-picker-option" aria-pressed={active}
                aria-describedby={`${idPrefix}-${c}-hint`} aria-disabled={unsupported || undefined}
                onClick={() => {
                  if (unsupported) return;
                  if (c === 'recorded') { setRecordedOpen((o) => !o || !active); return; }
                  onConnect(c);
                }}
              >
                <span className="lab-picker-icon" data-choice={c}>{ICON[c]}</span>
                <span className="lab-picker-text">
                  <span className="lab-picker-label">{t(`source.${c}` as const)}</span>
                  <span id={`${idPrefix}-${c}-hint`} className="lab-picker-hint">{unsupported ? SERIAL_UNSUPPORTED : t(`source.${c}.hint` as const)}</span>
                </span>
              </button>
              {c === 'recorded' && recordedOpen && (
                <div className="lab-picker-sub">
                  <input ref={file} id={`${idPrefix}-file`} type="file" accept=".ndjson,.jsonl,.json,application/x-ndjson" className="sr-only"
                    onChange={(e) => void pickFile(e.target.files?.[0])} />
                  <label htmlFor={`${idPrefix}-file`} className="lab-btn">{t('source.pickFile')}</label>
                  {bundledCaptures().length > 0 && (
                    <div className="lab-picker-bundled">
                      <span className="lab-muted">{t('source.bundled')}</span>
                      {bundledCaptures().map((name) => (
                        <button key={name} type="button" className="lab-linkbtn"
                          onClick={async () => onConnect('recorded', { recordedText: await bundledCapture(name), recordedName: name.replace(/\.ndjson$/, '') })}>
                          {name.replace(/\.ndjson$/, '')}
                        </button>
                      ))}
                    </div>
                  )}
                  {fileError && <p className="lab-error" role="alert">{fileError}</p>}
                </div>
              )}
              {active && failed && (
                <p className="lab-error" role="alert">
                  {failed} <button type="button" className="lab-linkbtn" onClick={() => onConnect(c)}>{t('source.retry')}</button>
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <details className="lab-diag">
        <summary>{t('source.details')}</summary>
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
    </div>
  );
}
