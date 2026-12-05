// Says plainly why a request did not produce a lab, and what to do instead.
import { CircleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Failure } from './useConversation';

const TITLE: Record<Failure['kind'], string> = {
  unavailable: 'Builder offline.',
  error: 'That did not work.',
  invalid: 'That lab did not pass the checks.',
};

export function FailureNote({ failure, onDismiss, children }: { failure: Failure; onDismiss?: () => void; children?: ReactNode }) {
  return (
    <div className="fail" role="alert" data-kind={failure.kind}>
      <div className="fail__row">
        <CircleAlert size={16} aria-hidden="true" className="fail__icon" />
        <div className="fail__text">
          <p className="fail__msg">
            <strong>{TITLE[failure.kind]}</strong> {failure.message}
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
          <button type="button" className="fail__x" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}
