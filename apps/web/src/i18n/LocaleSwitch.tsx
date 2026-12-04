// Language switch: a compact button showing the current language code; each press moves to the next.
import { LOCALE_NAME, LOCALES, type Locale } from './core';
import { useLocale } from './react';
import './i18n.css';

/** The switch speaks the target language, so a reader who doesn't know the current one can still find theirs. */
const SWITCH_TO: Record<Locale, string> = { en: 'Switch to English', sv: 'Byt till svenska' };

export function LocaleSwitch({ className }: { className?: string }) {
  const { locale, setLocale } = useLocale();
  const next = LOCALES[(LOCALES.indexOf(locale) + 1) % LOCALES.length] ?? 'en';
  return (
    <button
      type="button"
      className={`ts-locale${className ? ` ${className}` : ''}`}
      onClick={() => setLocale(next)}
      aria-label={`${LOCALE_NAME[locale]}. ${SWITCH_TO[next]}`}
      title={SWITCH_TO[next]}
    >
      <span aria-hidden="true">{locale.toUpperCase()}</span>
    </button>
  );
}
