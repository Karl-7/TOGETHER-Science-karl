# i18n: English and Swedish

A small, typed translation layer for the web app. English is the default; Swedish (`sv`) is the second
locale. The choice is stored in `localStorage` (`together.locale`) and mirrored on `<html lang>`, so screen
readers and hyphenation follow it.

Translation changes words only. Numbers keep their value, and units and scientific symbols (`s`, `mm`,
`m/s^2`, `T`, `L`, `g`) are written exactly as in English. The only change to a number is its notation:
Swedish uses a decimal comma, a space between thousands and a true minus sign (`−`).

## API

```ts
import { defineDictionary, useT, useLocale, LocaleSwitch, common } from '../i18n';
```

| Export | What it does |
|---|---|
| `defineDictionary(en, sv)` | Declares a dictionary. `sv` is type-checked against the keys of `en`. |
| `useT(dict)` | Hook returning `t(key, vars?)` for the current locale. Keys are typed. |
| `useLocale()` | `{ locale, setLocale, formatNumber, formatQuantity }`, bound to the current locale. |
| `translate(dict, locale, key, vars?)` | Same as `t`, outside React. `getLocale()` gives the current locale. |
| `formatNumber(v, locale, opts?)` | `Intl.NumberFormat` for the locale. Never rounds unless `opts` asks. |
| `formatQuantity(v, unit, locale, opts?)` | `1,42 s`: number, no-break space, unit unchanged. |
| `MessageKey<typeof dict>` | Type of a dictionary's keys, for props that take a key. |
| `LocaleSwitch` | Compact language button (shown in the top bar). |
| `common` | Shared vocabulary: evidence classes, data sources, physics terms. |

Placeholders are written `{name}`. Numeric values passed for them are formatted for the locale:
`t('result.period', { T: 1.42 })` gives `Periodtid 1,42` in Swedish. Missing Swedish text falls back to
English, then to the key itself, so a gap is visible but never breaks the page.

## Adding translations to a space

1. Create `messages.ts` in your own folder (the shell's is `src/shell/messages.ts`):

   ```ts
   import { defineDictionary } from '../i18n';

   export const labMessages = defineDictionary(
     {
       'prediction.title': 'Your prediction',
       'result.period': 'Measured period {T} s',
     },
     {
       'prediction.title': 'Din förutsägelse',
       'result.period': 'Uppmätt periodtid {T} s',
     },
   );
   ```

2. Use it in components:

   ```tsx
   const t = useT(labMessages);
   const { formatQuantity } = useLocale();
   return <p>{t('prediction.title')}: {formatQuantity(1.42, 's')}</p>;
   ```

3. Add your dictionary to the `dictionaries` test in `i18n.test.ts` so key parity and placeholders are checked.

Key names are `<area>.<name>` in camelCase (`nav.lab`, `station.checkAgain`, `home.step1Body`). Keep each
space's text in its own dictionary; reuse `common` for terms that must read the same everywhere.

## Swedish physics terms

Use these so the same idea has the same word across the app (also in `common.ts`):

| English | Swedish |
|---|---|
| period | periodtid |
| pendulum | pendel |
| measurement | mätning |
| uncertainty | osäkerhet (mätosäkerhet when it is about a measurement) |
| prediction | förutsägelse (a learner's guess); hypotes (a testable statement with a reason) |
| model | modell |
| trial | försök |
| mean | medelvärde |
| gravitational acceleration | tyngdacceleration |
| measured / derived / predicted / illustrative | uppmätt / härlett / förutsagt / illustrativt |
| rehearsal (labelled sample data) | övning, övningsläge |

Write Swedish in sentence case, as in English. Keep units, symbols and numbers out of the dictionary where
you can, and format numbers with `formatNumber` or `formatQuantity` rather than string concatenation.
