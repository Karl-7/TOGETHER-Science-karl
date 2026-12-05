// Says plainly why a request did not produce a lab, and what to do instead.
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Failure } from './useConversation';

const TITLE: Record<Failure['kind'], string> = {
  unavailable: 'The lab builder is offline',
  error: 'That request did not work',
  invalid: 'The lab did not pass the checks',
};

export function FailureNote({ failure, onDismiss, children }: { failure: Failure; onDismiss?: () => void; children?: ReactNode }) {
  return (
    <div className="fail" role="alert" data-kind={failure.kind}>
      <div className="fail__head">
        <strong>{TITLE[failure.kind]}</strong>
        {onDismiss && (
          <button type="button" className="fail__x" aria-label="Dismiss" onClick={onDismiss}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="fail__msg">
        {failure.kind === 'unavailable' ? `${failure.message} Nothing was generated.` : failure.message}
      </p>
      {failure.details.length > 0 && (
        <ul className="fail__details">
          {failure.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}
