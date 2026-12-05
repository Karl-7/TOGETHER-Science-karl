// Read the lab assistant's replies aloud with the browser's own speech synthesis (no server call, no cost).
// The replies are in English and so is the voice; the teacher can mute it, pick another voice, and it stops when
// they start talking. Network voices (`localService: false`: Edge's "Natural" voices, Chrome's Google voices) are
// neural and sound far more human than the operating system's local ones, so they come first.
import { useCallback, useEffect, useState } from 'react';
import { SPEECH_LANG } from './useSpeech';

interface VoiceLike {
  lang: string;
  name: string;
  localService?: boolean;
}

const norm = (lang: string) => lang.replace(/_/g, '-').toLowerCase();

/**
 * The voices that can read `lang`, best first: exactly that language and region before the same language elsewhere,
 * and within each, network voices before local ones. The browser's own order is kept otherwise.
 */
export function voicesFor<V extends VoiceLike>(voices: readonly V[], lang: string): V[] {
  const want = norm(lang);
  const primary = want.split('-')[0];
  const rank = (v: V) => (norm(v.lang) === want ? 0 : 2) + (v.localService === false ? 0 : 1);
  return voices
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => norm(v.lang).split('-')[0] === primary)
    .sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i)
    .map(({ v }) => v);
}

/** The voice for `lang`: the teacher's choice when the browser still has it, else the best of voicesFor. */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: string, chosen?: string | null): V | undefined {
  const fit = voicesFor(voices, lang);
  return (chosen ? fit.find((v) => v.name === chosen) : undefined) ?? fit[0];
}

const MUTE_KEY = 'openlabs-voice-muted';
const VOICE_KEY = 'openlabs-voice-name';

function stored(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: the choice lasts for this page */
  }
}

export interface Speaker {
  supported: boolean;
  muted: boolean;
  setMuted: (muted: boolean) => void;
  /** Names of the voices that can read the replies, best first. */
  voices: string[];
  /** The voice in use. */
  voice: string | null;
  /** Choose a voice and say a short sample in it. */
  setVoice: (name: string, sample: string) => void;
  speak: (text: string) => void;
  stop: () => void;
}

export function useSpeak(): Speaker {
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  const [muted, setMutedState] = useState(() => stored(MUTE_KEY) === '1');
  const [chosen, setChosen] = useState(() => stored(VOICE_KEY));
  // Browsers fill the voice list late (Chrome after 'voiceschanged'), so keep it in state.
  const [all, setAll] = useState<SpeechSynthesisVoice[]>(() => synth?.getVoices() ?? []);
  useEffect(() => {
    if (!synth) return;
    const update = () => setAll(synth.getVoices());
    update();
    synth.addEventListener?.('voiceschanged', update);
    return () => synth.removeEventListener?.('voiceschanged', update);
  }, [synth]);
  const current = pickVoice(all, SPEECH_LANG, chosen);

  const stop = useCallback(() => synth?.cancel(), [synth]);
  const setMuted = useCallback(
    (m: boolean) => {
      setMutedState(m);
      if (m) synth?.cancel();
      store(MUTE_KEY, m ? '1' : '0');
    },
    [synth],
  );
  const say = useCallback(
    (text: string, voice: SpeechSynthesisVoice | undefined) => {
      if (!synth || !text) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = voice?.lang ?? SPEECH_LANG;
      if (voice) u.voice = voice;
      synth.speak(u);
    },
    [synth],
  );
  const speak = useCallback(
    (text: string) => {
      if (!muted) say(text, current);
    },
    [say, muted, current],
  );
  const setVoice = useCallback(
    (name: string, sample: string) => {
      setChosen(name);
      store(VOICE_KEY, name);
      say(sample, pickVoice(all, SPEECH_LANG, name));
    },
    [say, all],
  );
  useEffect(() => () => synth?.cancel(), [synth]);
  return {
    supported: !!synth,
    muted,
    setMuted,
    voices: voicesFor(all, SPEECH_LANG).map((v) => v.name),
    voice: current?.name ?? null,
    setVoice,
    speak,
    stop,
  };
}
