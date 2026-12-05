// Says plainly why a request did not produce a lab, and what to do instead.
import { CircleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Failure } from './useConversation';
import { useT } from '../i18n';
import { creatorMessages, useRuntimeText } from './messages';

// The messages for these already say what happened; a raw server error gets a plain lead-in.
const TITLE: Record<Failure['kind'], 'fail.error' | ''> = {
  unavailable: '',
  error: 'fail.error',
  invalid: '',
};

export function FailureNote({ failure, onDismiss, children }: { failure: Failure; onDismiss?: () => void; children?: ReactNode }) {
  const t = useT(creatorMessages);
  const say = useRuntimeText();
  const title = TITLE[failure.kind];
  return (
    <div className="fail" role="alert" data-kind={failure.kind}>
      <div className="fail__row">
        <CircleAlert size={16} aria-hidden="true" className="fail__icon" />
        <div className="fail__text">
          <p className="fail__msg">
            {title && <strong>{t(title)} </strong>}
            {say(failure.message)}
          </p>
          {failure.details.length > 0 && (
            <ul className="fail__details">
              {failure.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
        {onDismiss && (
          <button type="button" className="fail__x" aria-label={t('fail.dismiss')} title={t('fail.dismiss')} onClick={onDismiss}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}
