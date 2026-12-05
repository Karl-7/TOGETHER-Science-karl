// Speak or type to the lab builder. One bar for building a new lab and for changing the current one.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, Mic, Square, Undo2 } from 'lucide-react';
import { joinWords, useSpeech } from './useSpeech';
import { useT } from '../i18n';
import { creatorMessages, useRuntimeText } from './messages';

export interface AskBarProps {
  onAsk: (text: string) => void;
  busy: boolean;
  status?: string;
  /** Show the status line above the bar while busy (off when the page shows progress elsewhere). */
  showStatus?: boolean;
  placeholder: string;
  onCancel?: () => void;
  onUndo?: () => void;
  canUndo?: boolean;
  /** Visual size: 'hero' on the empty creator, 'dock' under a lab. */
  size?: 'hero' | 'dock';
  autoFocus?: boolean;
  /** Put text back in the bar (a request that failed, ready to rephrase). A new `n` refills again. */
  refill?: { text: string; n: number };
  /** Called when the microphone starts listening (to stop a reply being read aloud, say). */
  onListen?: () => void;
}

export function AskBar({ onAsk, busy, status, showStatus = true, placeholder, onCancel, onUndo, canUndo, size = 'dock', autoFocus, refill, onListen }: AskBarProps) {
  const t = useT(creatorMessages);
  const say = useRuntimeText();
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const send = (t: string) => {
    const v = t.trim();
    if (!v || busy) return;
    onAsk(v);
    setText('');
  };
  // Speech goes into the composer after what was already typed; the teacher reads it, fixes it and sends it.
  const typed = useRef('');
  const speech = useSpeech((heard) => {
    setText(joinWords(typed.current, heard));
    input.current?.focus({ preventScroll: true });
  });
  const shown = speech.listening ? joinWords(typed.current, speech.transcript) : text;
  useEffect(() => {
    if (!refill) return;
    setText(refill.text);
    input.current?.focus({ preventScroll: true });
  }, [refill]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!speech.listening) send(text);
  };

  return (
    <div className={`ask ask--${size}`} data-busy={busy || undefined} data-listening={speech.listening || undefined}>
      {speech.listening && <VoiceWave transcript={speech.transcript} />}
      {busy && showStatus && (
        <div className="ask__status" role="status">
          <span className="ask__spinner" aria-hidden="true" />
          <span className="ask__status-text">{status ? say(status) : t('ask.working')}</span>
        </div>
      )}
      {speech.error && !speech.listening && <p className="ask__error">{say(speech.error)}</p>}
      <form className="ask__bar" onSubmit={submit} onClick={(e) => e.target === e.currentTarget && input.current?.focus()}>
        <label className="visually-hidden" htmlFor={`ask-${size}`}>
          {placeholder}
        </label>
        <textarea
          id={`ask-${size}`}
          ref={input}
          className="ask__input"
          rows={1}
          value={shown}
          readOnly={speech.listening}
          placeholder={speech.listening ? t('ask.listening') : placeholder}
          autoFocus={autoFocus}
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!speech.listening) send(text);
            }
          }}
        />
        <div className="ask__tools">
          {onUndo && canUndo && (
            <button type="button" className="ask__icon" aria-label={t('ask.undoLast')} title={t('ask.undo')} disabled={!canUndo} onClick={onUndo}>
              <Undo2 size={18} aria-hidden="true" />
            </button>
          )}
          {speech.supported && (
            <button
              type="button"
              className="ask__icon ask__mic"
              aria-pressed={speech.listening}
              aria-label={speech.listening ? t('ask.stopListening') : t('ask.speak')}
              title={speech.listening ? t('ask.stopListening') : t('ask.speak')}
              disabled={busy}
              onClick={() => {
                if (speech.listening) return speech.stop();
                typed.current = text;
                onListen?.();
                speech.start();
              }}
            >
              <Mic size={18} aria-hidden="true" />
            </button>
          )}
          {busy && onCancel ? (
            <button type="button" className="ask__send" aria-label={t('ask.stop')} title={t('ask.stop')} onClick={onCancel}>
              <Square size={12} aria-hidden="true" fill="currentColor" />
            </button>
          ) : (
            <button type="submit" className="ask__send" aria-label={t('ask.send')} title={t('ask.send')} disabled={!text.trim() || busy || speech.listening}>
              <ArrowUp size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

/**
 * A live waveform while listening. On a desktop it follows the microphone level; on phones (where a second
 * microphone stream can interrupt speech recognition) it breathes and jumps as words are heard.
 */
function VoiceWave({ transcript }: { transcript: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const kick = useRef(0);
  useEffect(() => {
    kick.current = 1;
  }, [transcript]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    let raf = 0;
    let stream: MediaStream | null = null;
    let audio: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let data: Uint8Array<ArrayBuffer> | null = null;
    let alive = true;
    const fine = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
    if (fine && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .then((s) => {
          if (!alive) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          stream = s;
          const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AC) return;
          audio = new AC();
          analyser = audio.createAnalyser();
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = 0.72;
          audio.createMediaStreamSource(s).connect(analyser);
          data = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        })
        .catch(() => {
          /* no level: the synthetic wave carries on */
        });
    }

    const levels = new Float32Array(256);
    const start = performance.now();
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const t = (performance.now() - start) / 1000;
      let level = 0;
      if (analyser && data) {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i]! - 128) / 128;
          sum += v * v;
        }
        level = Math.max(0.14 + 0.08 * Math.sin(t * 2.1) ** 2, Math.min(1, Math.sqrt(sum / data.length) * 9));
      } else {
        kick.current *= 0.94;
        level = 0.16 + 0.12 * Math.sin(t * 2.1) ** 2 + kick.current * 0.6;
      }
      const ink = getComputedStyle(el).color;
      const bw = 3;
      const gap = 3;
      const BARS = Math.min(256, Math.max(8, Math.floor((w + gap) / (bw + gap))));
      ctx.fillStyle = ink;
      for (let i = 0; i < BARS; i++) {
        const c = 1 - Math.abs(i - (BARS - 1) / 2) / (BARS / 2);
        const shape = 0.35 + 0.65 * Math.sin(c * Math.PI * 0.5);
        const wobble = 0.5 + 0.5 * Math.sin(t * 6 + i * 0.55) * Math.sin(t * 2.7 + i * 0.23);
        const target = Math.max(0.08, level * shape * (0.6 + 0.8 * wobble));
        levels[i] = levels[i]! + (target - levels[i]!) * 0.35;
        const bh = Math.max(3, levels[i]! * h);
        const x = i * (bw + gap);
        ctx.globalAlpha = 0.35 + 0.65 * c;
        ctx.beginPath();
        ctx.roundRect(x, (h - bh) / 2, bw, bh, bw / 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      void audio?.close();
    };
  }, []);

  return <canvas ref={canvas} className="ask__wave" aria-hidden="true" />;
}
