import type { MetadataRoute } from 'next';
import { locales } from '@/i18n/routing';
import { allPosts, postLocales } from '@/site/blog';
import { languageAlternates, pageUrl } from '@/site/seo';
import { TOOL_PAGES } from '@/tools/list';

/** One sitemap with every page in every language, each with its hreflang alternates. */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ['', ...TOOL_PAGES.map((t) => `/${t.slug}`), '/pricing', '/blog', '/privacy'];
  const entries: MetadataRoute.Sitemap = [];
  for (const path of pages) {
    for (const locale of locales) {
      entries.push({
        url: pageUrl(locale, path),
        changeFrequency: path === '' || path === '/blog' ? 'weekly' : 'monthly',
        priority: path === '' ? 1 : path.startsWith('/blog') || path === '/privacy' ? 0.4 : 0.8,
        alternates: { languages: languageAlternates(path) },
      });
    }
  }
  for (const post of allPosts()) {
    const path = `/blog/${post.slug}`;
    entries.push({
      url: pageUrl(post.locale, path),
      lastModified: post.date,
      changeFrequency: 'yearly',
      priority: 0.5,
      alternates: { languages: languageAlternates(path, postLocales(post.slug)) },
    });
  }
  return entries;
}
