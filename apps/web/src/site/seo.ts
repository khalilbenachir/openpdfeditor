import type { Metadata } from 'next';
import { locales, routing, type Locale } from '@/i18n/routing';
import { SITE_NAME, SITE_URL } from './config';

/** Open Graph locale codes. */
const OG_LOCALE: Record<Locale, string> = {
  en: 'en_US',
  fr: 'fr_FR',
  es: 'es_ES',
  pt: 'pt_BR',
  nl: 'nl_NL',
  ar: 'ar_AR',
};

/** Absolute URL of a page in one language. `path` is '' for the home page or '/merge-pdf'. */
export function pageUrl(locale: string, path: string): string {
  return `${SITE_URL}/${locale}${path}`;
}

/** hreflang map for a page that exists in the given languages (all six by default). */
export function languageAlternates(
  path: string,
  available: readonly string[] = locales,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const l of available) map[l] = pageUrl(l, path);
  const fallback = available.includes(routing.defaultLocale)
    ? routing.defaultLocale
    : available[0]!;
  map['x-default'] = pageUrl(fallback, path);
  return map;
}

/**
 * Title, description, canonical, hreflang, Open Graph and Twitter card for one page.
 * `image` is a path under the site (an /og/... PNG).
 */
export function pageMetadata({
  locale,
  path,
  title,
  description,
  image,
  available,
  type = 'website',
}: {
  locale: string;
  path: string;
  title: string;
  description: string;
  image?: string;
  available?: readonly string[];
  type?: 'website' | 'article';
}): Metadata {
  const url = pageUrl(locale, path);
  const images = image ? [{ url: `${SITE_URL}${image}`, width: 1200, height: 630 }] : undefined;
  const others = (available ?? locales).filter((l) => l !== locale) as Locale[];
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    alternates: { canonical: url, languages: languageAlternates(path, available) },
    openGraph: {
      type,
      url,
      siteName: SITE_NAME,
      title,
      description,
      locale: OG_LOCALE[locale as Locale],
      alternateLocale: others.map((l) => OG_LOCALE[l]),
      images,
    },
    twitter: { card: 'summary_large_image', title, description, images: images?.map((i) => i.url) },
  };
}

/** Serialize JSON-LD safely inside a <script> tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
