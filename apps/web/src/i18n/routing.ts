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
  // Remember the visitor's choice for a year; the first visit uses the browser's languages.
  localeCookie: { maxAge: 60 * 60 * 24 * 365 },
  // hreflang links are in each page's <head> (src/site/seo.ts), not in a Link header.
  alternateLinks: false,
});

/** Each language's own name, for the language switcher. */
export const localeNames: Record<Locale, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  pt: 'Português',
  nl: 'Nederlands',
  ar: 'العربية',
};
