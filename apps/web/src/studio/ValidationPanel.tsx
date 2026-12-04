// Live checks with one-click remedies. A remedy is previewed and applied only after the teacher confirms.
import { useState } from 'react';
import type { CompilerDiagnostic, Readiness, Remedy } from '@together/protocol';
import { BLOCKS, blockOfPath, type BlockId, type Manifest } from './model';
import type { CheckState } from './useCompile';

const READINESS_TEXT: Record<Readiness, string> = {
  ready: 'Ready to run',
  'needs-calibration': 'Needs calibration',
  'needs-apparatus': 'Needs apparatus',
  'compatible-alternative': 'Runs on an alternative channel',
  'missing-module': 'Missing a module',
  'rehearsal-only': 'Rehearsal only',
  invalid: 'Not runnable',
};

export function ReadinessBadge({ state }: { state: CheckState }) {
  const errors = state.diagnostics.filter((d) => d.severity === 'error').length;
  let tone = 'neutral', text = 'Checking…';
  if (state.status === 'unavailable') {
    tone = errors ? 'bad' : 'warn';
    text = errors ? `${errors} to fix` : 'Checker unavailable';
  } else if (state.status === 'done') {
    const r = errors ? 'invalid' : state.report.readiness;
    tone = r === 'ready' ? 'good' : r === 'invalid' || r === 'missing-module' ? 'bad' : 'warn';
    text = errors ? `${errors} to fix` : READINESS_TEXT[r];
  }
  return (
    <span className={`st-badge st-${tone}`} role="status" aria-live="polite">
      {text}
    </span>
  );
}

const GROUPS: { sev: CompilerDiagnostic['severity']; title: string }[] = [
  { sev: 'error', title: 'Must fix' },
  { sev: 'warning', title: 'Warnings' },
  { sev: 'pending-test', title: 'Still to test' },
  { sev: 'suggestion', title: 'Suggestions' },
];

function describeOp(op: NonNullable<Remedy['patch']>[number]): string {
  const where = op.path.split('/').filter((x) => x && x !== '-' && !/^\d+$/.test(x)).join(' › ');
  const v = op.value as Record<string, unknown> | string | number | undefined;
  const val = v === undefined ? '' : typeof v === 'object' && v ? String(v.text ?? v.why ?? v.label ?? JSON.stringify(v)) : String(v);
  return op.op === 'remove' ? `Remove ${where}` : op.op === 'add' ? `Add to ${where}: ${val}` : `Set ${where} to ${val}`;
}

function DiagnosticItem({ d, m, onApply, onJump }: { d: CompilerDiagnostic; m: Manifest; onApply: (r: Remedy) => string | undefined; onJump: (b: BlockId) => void }) {
  const [pending, setPending] = useState<Remedy | null>(null);
  const [error, setError] = useState<string>();
  const block = blockOfPath(m, d.path);
  const blockTitle = BLOCKS.find((b) => b.id === block)?.title;
  return (
    <li className={`st-diag st-${d.severity}`} title={d.code}>
      <p>{d.message}</p>
      <div className="st-diag-meta">
        {blockTitle && (
          <button type="button" className="st-link" onClick={() => onJump(block!)}>
            {blockTitle}
          </button>
        )}
      </div>
      {d.remedies.filter((r) => !r.patch?.length).map((r, i) => (
        <p key={i} className="st-hint">{r.label}</p>
      ))}
      {d.remedies.some((r) => r.patch?.length) && !pending && (
        <div className="st-remedies">
          {d.remedies.filter((r) => r.patch?.length).map((r, i) => (
            <button type="button" key={i} onClick={() => setPending(r)}>
              {r.label}
            </button>
          ))}
        </div>
      )}
      {pending && (
        <div className="st-confirm">
          <ul>{pending.patch!.map((op, i) => <li key={i}>{describeOp(op)}</li>)}</ul>
          <button type="button" className="st-primary" onClick={() => { const e = onApply(pending); setError(e); if (!e) setPending(null); }}>
            Apply
          </button>
          <button type="button" onClick={() => setPending(null)}>Cancel</button>
          {error && <p className="st-bad">{error}</p>}
        </div>
      )}
    </li>
  );
}

export function ValidationPanel({ state, m, onApply, onJump }: { state: CheckState; m: Manifest; onApply: (r: Remedy) => string | undefined; onJump: (b: BlockId) => void }) {
  const total = state.diagnostics.length;
  return (
    <section className="st-panel" aria-label="Checks">
      {state.status === 'done' && state.report.readiness === 'compatible-alternative' && (
        <small className="st-note">Uses {Object.values(state.report.resolvedChannels).join(', ')}</small>
      )}
      {state.status === 'unavailable' && <p className="st-note">Instrument checks offline. Publishing waits for them.</p>}
      {state.status === 'done' && total === 0 && <p className="st-ok">No issues found.</p>}
      {GROUPS.map(({ sev, title }) => {
        const items = state.diagnostics.filter((d) => d.severity === sev);
        if (!items.length) return null;
        const list = (
          <ul className="st-diags">
            {items.map((d, i) => (
              <DiagnosticItem key={`${d.code}${d.path}${i}`} d={d} m={m} onApply={onApply} onJump={onJump} />
            ))}
          </ul>
        );
        const heading = (
          <>
            {title} <span className="st-count">{items.length}</span>
          </>
        );
        // Suggestions start folded so errors and warnings stay in view.
        return sev === 'suggestion' ? (
          <details key={sev} className="st-fold">
            <summary>{heading}</summary>
            {list}
          </details>
        ) : (
          <div key={sev}>
            <h4>{heading}</h4>
            {list}
          </div>
        );
      })}
    </section>
  );
}
