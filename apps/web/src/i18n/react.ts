// React bindings for the locale store.
import { useCallback, useMemo } from 'react';
import {
  formatNumber,
  formatQuantity,
  translate,
  useLocaleStore,
  type Dictionary,
  type Locale,
  type MessageKey,
  type MessageVars,
} from './core';

export interface LocaleApi {
  locale: Locale;
  setLocale: (l: Locale) => void;
  /** Locale-formatted number (decimal comma in Swedish). */
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  /** Locale-formatted number followed by its unit, unchanged. */
  formatQuantity: (value: number, unit: string, options?: Intl.NumberFormatOptions) => string;
}

/** Current locale plus formatters bound to it. Re-renders the caller when the language changes. */
export function useLocale(): LocaleApi {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return useMemo(
    () => ({
      locale,
      setLocale,
      formatNumber: (v, o) => formatNumber(v, locale, o),
      formatQuantity: (v, u, o) => formatQuantity(v, u, locale, o),
    }),
    [locale, setLocale],
  );
}

export type TFunction<D extends Dictionary> = (key: MessageKey<D>, vars?: MessageVars) => string;

/** `const t = useT(messages); t('nav.lab')`. Typed against the dictionary's English keys. */
export function useT<D extends Dictionary>(dict: D): TFunction<D> {
  const locale = useLocaleStore((s) => s.locale);
  return useCallback((key: MessageKey<D>, vars?: MessageVars) => translate(dict, locale, key, vars), [dict, locale]);
}
