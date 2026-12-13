import { defineRouting } from 'next-intl/routing';

/** English is the main language and the fallback for any missing string. */
export const locales = ['en', 'fr', 'es', 'pt', 'nl', 'ar'] as const;
export type Locale = (typeof locales)[number];

/** Languages written right to left. */
export const rtlLocales: readonly Locale[] = ['ar'];

export function directionOf(locale: Locale): 'ltr' | 'rtl' {
  return rtlLocales.includes(locale) ? 'rtl' : 'ltr';
}

export const routing = defineRouting({
  locales,
  defaultLocale: 'en',
  localePrefix: 'always',
});
