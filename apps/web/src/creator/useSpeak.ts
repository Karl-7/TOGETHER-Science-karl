// Read the lab assistant's replies aloud with the browser's own speech synthesis (no server call, no cost).
// The replies are in English and so is the voice; the teacher can mute it, and it stops when they start talking.
import { useCallback, useEffect, useState } from 'react';
import { SPEECH_LANG } from './useSpeech';

interface VoiceLike {
  lang: string;
}

const norm = (lang: string) => lang.replace(/_/g, '-').toLowerCase();

/** The voice for `lang`: one for exactly that language and region, else one for the same language. */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: string): V | undefined {
  const want = norm(lang);
  const primary = want.split('-')[0];
  return voices.find((v) => norm(v.lang) === want) ?? voices.find((v) => norm(v.lang).split('-')[0] === primary);
}

const MUTE_KEY = 'openlabs-voice-muted';

export interface Speaker {
  supported: boolean;
  muted: boolean;
  setMuted: (muted: boolean) => void;
  speak: (text: string) => void;
  stop: () => void;
}

export function useSpeak(): Speaker {
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  const [muted, setMutedState] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const stop = useCallback(() => synth?.cancel(), [synth]);
  const setMuted = useCallback(
    (m: boolean) => {
      setMutedState(m);
      if (m) synth?.cancel();
      try {
        localStorage.setItem(MUTE_KEY, m ? '1' : '0');
      } catch {
        /* private mode: the choice lasts for this page */
      }
    },
    [synth],
  );
  const speak = useCallback(
    (text: string) => {
      if (!synth || muted || !text) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = SPEECH_LANG;
      const voice = pickVoice(synth.getVoices(), SPEECH_LANG);
      if (voice) u.voice = voice;
      synth.speak(u);
    },
    [synth, muted],
  );
  useEffect(() => () => synth?.cancel(), [synth]);
  return { supported: !!synth, muted, setMuted, speak, stop };
}
