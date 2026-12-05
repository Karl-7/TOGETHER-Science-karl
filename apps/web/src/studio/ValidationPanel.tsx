// Compiler status in plain words, and the list of checks. A check leads to its field; a remedy is
// previewed and applied only after the teacher confirms.
import type { CompilerDiagnostic, Remedy } from '@together/protocol';
import { Disclosure } from '../design';
import { useT, type TFunction } from '../i18n';
import { REGISTRY } from './compat';
import { RemedyActions } from './fields';
import { studioMessages } from './messages';
import { sectionOfPath, type Manifest } from './model';
import type { CheckState } from './useCompile';

type T = TFunction<typeof studioMessages>;
export type Tone = 'good' | 'warn' | 'bad' | 'neutral';

const count = (s: CheckState, sev: CompilerDiagnostic['severity']) => s.diagnostics.filter((d) => d.severity === sev).length;

/** Names of the modules that provide the channels the experiment resolved to. */
function moduleNames(state: CheckState): string[] {
  if (state.status !== 'done') return [];
  const ids = new Set(Object.values(state.report.resolvedChannels));
  return REGISTRY.filter((mod) => mod.channels.some((c) => ids.has(c.id))).map((mod) => mod.name);
}

/** One headline and one sentence: can this experiment run, and if not, why. */
export function statusText(state: CheckState, t: T): { tone: Tone; head: string; body?: string } {
  const errors = count(state, 'error');
  const pending = count(state, 'pending-test');
  const pendingText = pending ? ` ${pending === 1 ? t('status.pendingOne') : t('status.pendingMany', { n: pending })}` : '';
  if (errors) {
    return { tone: 'bad', head: t('status.invalid'), body: errors === 1 ? t('status.invalidOne') : t('status.invalidMany', { n: errors }) };
  }
  if (state.status === 'checking') return { tone: 'neutral', head: t('status.checking') };
  if (state.status === 'unavailable') return { tone: 'warn', head: t('status.unavailable'), body: t('status.unavailableBody') };
  const r = state.report.readiness;
  if (r === 'ready') return { tone: 'good', head: t('status.ready'), body: pendingText.trim() || undefined };
  if (r === 'needs-calibration') return { tone: 'warn', head: t('status.calibration'), body: pendingText.trim() || undefined };
  if (r === 'compatible-alternative') return { tone: 'good', head: t('status.alternative'), body: pendingText.trim() || undefined };
  if (r === 'needs-apparatus') return { tone: 'warn', head: t('status.apparatus'), body: pendingText.trim() || undefined };
  if (r === 'missing-module') return { tone: 'bad', head: t('status.missing') };
  const mods = moduleNames(state);
  return {
    tone: 'good',
    head: t('status.possible'),
    body: (mods.length ? t('status.rehearsalWith', { modules: mods.join(', ') }) : t('status.rehearsal')) + pendingText,
  };
}

export function StatusSummary({ state }: { state: CheckState }) {
  const t = useT(studioMessages);
  const s = statusText(state, t);
  return (
    <div className={`st-status st-tone-${s.tone}`} role="status" aria-live="polite" aria-atomic="true">
      <p className="st-status-head">
        <span className="st-dot" aria-hidden="true" />
        {s.head}
      </p>
      {s.body && <p className="st-status-body">{s.body}</p>}
    </div>
  );
}

/** Short form for the phone's check bar. */
export function statusShort(state: CheckState, t: T): { tone: Tone; text: string } {
  const errors = count(state, 'error');
  if (errors) return { tone: 'bad', text: t('issues.count', { n: errors }) };
  const s = statusText(state, t);
  return { tone: s.tone, text: s.head };
}

function DiagnosticItem({ d, m, onApply, onJump }: { d: CompilerDiagnostic; m: Manifest; onApply: (r: Remedy) => string | undefined; onJump: (d: CompilerDiagnostic) => void }) {
  const t = useT(studioMessages);
  const section = sectionOfPath(m, d.path);
  return (
    <li className={`st-diag st-${d.severity}`}>
      <p>{d.message}</p>
      <div className="st-diag-meta">
        {section && (
          <button type="button" className="st-link" onClick={() => onJump(d)}>
            {t('checks.goTo', { section: t(`section.${section}`) })}
          </button>
        )}
        <span className="st-code">{d.code}</span>
      </div>
      <RemedyActions d={d} onApply={onApply} />
    </li>
  );
}

export function ValidationPanel({ state, m, onApply, onJump }: { state: CheckState; m: Manifest; onApply: (r: Remedy) => string | undefined; onJump: (d: CompilerDiagnostic) => void }) {
  const t = useT(studioMessages);
  const groups: { sev: CompilerDiagnostic['severity']; title: string }[] = [
    { sev: 'error', title: t('checks.error') },
    { sev: 'warning', title: t('checks.warning') },
    { sev: 'pending-test', title: t('checks.pending') },
    { sev: 'suggestion', title: t('checks.suggestion') },
  ];
  return (
    <section className="st-panel" aria-label={t('view.checks')}>
      <StatusSummary state={state} />
      {state.status === 'done' && state.diagnostics.length === 0 && <p className="st-ok">{t('checks.none')}</p>}
      {groups.map(({ sev, title }) => {
        const items = state.diagnostics.filter((d) => d.severity === sev);
        if (!items.length) return null;
        const list = (
          <ul className="st-diags">
            {items.map((d, i) => (
              <DiagnosticItem key={`${d.code}${d.path}${i}`} d={d} m={m} onApply={onApply} onJump={onJump} />
            ))}
          </ul>
        );
        // Notes start folded so errors and warnings stay in view.
        return sev === 'suggestion' ? (
          <Disclosure key={sev} summary={title} meta={<span className="st-count">{items.length}</span>}>
            {list}
          </Disclosure>
        ) : (
          <div key={sev}>
            <h3 className="st-group">
              {title} <span className="st-count">{items.length}</span>
            </h3>
            {list}
          </div>
        );
      })}
      <Disclosure summary={t('status.scope')}>
        <p className="st-note">{t('status.scopeBody')}</p>
      </Disclosure>
    </section>
  );
}
