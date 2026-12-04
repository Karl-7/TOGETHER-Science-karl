// Locale store, typed dictionaries and per-locale number formatting.
// Translation is a content layer only: numbers keep their value and units and symbols stay as written.
import { create } from 'zustand';

export type Locale = 'en' | 'sv';
export const LOCALES: Locale[] = ['en', 'sv'];
export const DEFAULT_LOCALE: Locale = 'en';

/** Each language's name in its own language (for the switch). */
export const LOCALE_NAME: Record<Locale, string> = { en: 'English', sv: 'Svenska' };

/** BCP 47 tag used for Intl formatting and <html lang>. */
export const LOCALE_TAG: Record<Locale, string> = { en: 'en-GB', sv: 'sv-SE' };

const KEY = 'together.locale';

export function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && (LOCALES as string[]).includes(v);
}

function readStored(): Locale {
  try {
    const v = localStorage.getItem(KEY);
    if (isLocale(v)) return v;
  } catch {
    /* storage unavailable: use the default */
  }
  return DEFAULT_LOCALE;
}

function applyLang(locale: Locale) {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

/* ---------- Dictionaries ---------- */

/** A flat map of message keys to text. Keys are dotted: `<area>.<name>`, e.g. `nav.lab`. */
export type Messages = Record<string, string>;

/** English is the source of truth; every other locale must have exactly the same keys. */
export interface Dictionary<M extends Messages = Messages> {
  en: M;
  sv: { [K in keyof M]: string };
}

/** The keys of a dictionary, for typing props that take a message key. */
export type MessageKey<D extends Dictionary> = keyof D['en'] & string;

/** Values substituted into `{name}` placeholders. Numbers are formatted for the locale. */
export type MessageVars = Record<string, string | number>;

/**
 * Define a dictionary. The second argument is checked against the first, so a missing or misspelled
 * Swedish key is a type error.
 */
export function defineDictionary<M extends Messages>(en: M, sv: { [K in keyof M]: string }): Dictionary<M> {
  return { en, sv };
}

/** Look up a key in a dictionary for a locale and fill `{placeholders}`. Falls back to English, then the key. */
export function translate<D extends Dictionary>(dict: D, locale: Locale, key: MessageKey<D>, vars?: MessageVars): string {
  const text = (dict[locale] as Messages)[key] ?? (dict.en as Messages)[key] ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => {
    const v = vars[name];
    if (v === undefined) return m;
    return typeof v === 'number' ? formatNumber(v, locale) : v;
  });
}

/* ---------- Numbers ---------- */

const formatters = new Map<string, Intl.NumberFormat>();

/**
 * Format a number for the locale (Swedish: decimal comma, space as thousands separator, minus sign U+2212).
 * Only the notation changes; the value is never rounded unless `options` asks for it.
 */
export function formatNumber(value: number, locale: Locale, options: Intl.NumberFormatOptions = {}): string {
  if (!Number.isFinite(value)) return String(value);
  const opts: Intl.NumberFormatOptions = { maximumFractionDigits: 20, ...options };
  const id = `${locale}|${JSON.stringify(opts)}`;
  let f = formatters.get(id);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE_TAG[locale], opts);
    formatters.set(id, f);
  }
  return f.format(value);
}

/**
 * A number with its unit, e.g. `1.42 s` / `1,42 s`. The unit (or scientific symbol) is written exactly as
 * given, separated by a no-break space so it never wraps away from its number.
 */
export function formatQuantity(value: number, unit: string, locale: Locale, options?: Intl.NumberFormatOptions): string {
  const n = formatNumber(value, locale, options);
  return unit ? `${n} ${unit}` : n;
}

/* ---------- Store ---------- */

interface LocaleStore {
  locale: Locale;
  setLocale: (l: Locale) => void;
}

/** The current language. English by default; persisted per browser; mirrored on <html lang>. */
export const useLocaleStore = create<LocaleStore>()((set) => ({
  locale: typeof window === 'undefined' ? DEFAULT_LOCALE : readStored(),
  setLocale: (locale) => {
    try {
      localStorage.setItem(KEY, locale);
    } catch {
      /* not persisted; still applied for this session */
    }
    applyLang(locale);
    set({ locale });
  },
}));

if (typeof window !== 'undefined') applyLang(useLocaleStore.getState().locale);

/** The current locale outside React (event handlers, plain functions). */
export function getLocale(): Locale {
  return useLocaleStore.getState().locale;
}
