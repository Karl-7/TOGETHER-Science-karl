// Speech to text with the browser's speech recognition. Shows words as they are heard and hands over the
// sentence when the speaker pauses.
import { useCallback, useEffect, useRef, useState } from 'react';

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface Speech {
  supported: boolean;
  listening: boolean;
  /** Words heard so far in this utterance. */
  transcript: string;
  error: string | null;
  start: () => void;
  stop: () => void;
}

/** `onDone` receives the full sentence after a pause. */
export function useSpeech(onDone: (text: string) => void, lang?: string): Speech {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const finalText = useRef('');
  const live = useRef('');
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => setSupported(!!recognitionCtor()), []);
  useEffect(() => () => rec.current?.abort(), []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || rec.current) return;
    const r = new Ctor();
    r.lang = lang ?? (typeof navigator !== 'undefined' ? navigator.language : 'en-US');
    r.continuous = false;
    r.interimResults = true;
    finalText.current = '';
    live.current = '';
    setTranscript('');
    setError(null);
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) finalText.current += res[0].transcript;
        else interim += res[0].transcript;
      }
      live.current = (finalText.current + interim).trim();
      setTranscript(live.current);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setError('Microphone access is blocked. Type instead.');
      else if (e.error === 'network') setError('Speech needs a connection. Type instead.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') setError('Did not catch that. Try again or type.');
    };
    r.onend = () => {
      rec.current = null;
      setListening(false);
      const text = (finalText.current || live.current).trim();
      if (text) done.current(text);
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      rec.current = null;
      setError('The microphone could not start. Type instead.');
    }
  }, [lang]);

  const stop = useCallback(() => rec.current?.stop(), []);

  return { supported, listening, transcript, error, start, stop };
}
