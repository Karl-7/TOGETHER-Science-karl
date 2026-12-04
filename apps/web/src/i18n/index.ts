// Translations and locale formatting. Import from 'i18n'. See README.md in this folder.
export {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_NAME,
  LOCALE_TAG,
  defineDictionary,
  formatNumber,
  formatQuantity,
  getLocale,
  isLocale,
  translate,
  useLocaleStore,
} from './core';
export type { Dictionary, Locale, MessageKey, MessageVars, Messages } from './core';
export { useLocale, useT } from './react';
export type { LocaleApi, TFunction } from './react';
export { common } from './common';
export { LocaleSwitch } from './LocaleSwitch';
