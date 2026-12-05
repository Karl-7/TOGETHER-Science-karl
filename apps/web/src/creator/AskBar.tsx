// Speak or type to the lab builder. One bar for building a new lab and for changing the current one.
import { useRef, useState, type FormEvent } from 'react';
import { ArrowUp, Mic, Square, Undo2 } from 'lucide-react';
import { useSpeech } from './useSpeech';

export interface AskBarProps {
  onAsk: (text: string) => void;
  busy: boolean;
  status?: string;
  placeholder: string;
  onCancel?: () => void;
  onUndo?: () => void;
  canUndo?: boolean;
  /** Visual size: 'hero' on the empty creator, 'dock' under a lab. */
  size?: 'hero' | 'dock';
  autoFocus?: boolean;
}

export function AskBar({ onAsk, busy, status, placeholder, onCancel, onUndo, canUndo, size = 'dock', autoFocus }: AskBarProps) {
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const send = (t: string) => {
    const v = t.trim();
    if (!v || busy) return;
    onAsk(v);
    setText('');
  };
  const speech = useSpeech((heard) => send(heard));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(text);
  };

  return (
    <div className={`ask ask--${size}`} data-busy={busy || undefined} data-listening={speech.listening || undefined}>
      {speech.listening && (
        <p className="ask__live" aria-live="polite">
          {speech.transcript || <span className="ask__listening">Listening</span>}
        </p>
      )}
      {busy && (
        <div className="ask__status" role="status">
          <span className="ask__line" aria-hidden="true" />
          <span className="ask__status-text">{status || 'Working'}</span>
        </div>
      )}
      {speech.error && !speech.listening && <p className="ask__error">{speech.error}</p>}
      <form className="ask__bar" onSubmit={submit}>
        {speech.supported && (
          <button
            type="button"
            className="ask__mic"
            aria-pressed={speech.listening}
            aria-label={speech.listening ? 'Stop listening' : 'Speak'}
            disabled={busy}
            onClick={() => (speech.listening ? speech.stop() : speech.start())}
          >
            <Mic size={size === 'hero' ? 30 : 24} aria-hidden="true" />
          </button>
        )}
        <label className="visually-hidden" htmlFor={`ask-${size}`}>
          {placeholder}
        </label>
        <textarea
          id={`ask-${size}`}
          ref={input}
          className="ask__input"
          rows={1}
          value={text}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(text);
            }
          }}
        />
        {onUndo && canUndo && (
          <button type="button" className="ask__icon" aria-label="Undo last change" title="Undo" disabled={!canUndo} onClick={onUndo}>
            <Undo2 size={20} aria-hidden="true" />
          </button>
        )}
        {busy && onCancel ? (
          <button type="button" className="ask__send" aria-label="Stop" onClick={onCancel}>
            <Square size={16} aria-hidden="true" fill="currentColor" />
          </button>
        ) : (
          <button type="submit" className="ask__send" aria-label="Send" disabled={!text.trim() || busy}>
            <ArrowUp size={22} aria-hidden="true" />
          </button>
        )}
      </form>
    </div>
  );
}
