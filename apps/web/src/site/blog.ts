import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { marked } from 'marked';
import { locales } from '@/i18n/routing';

/**
 * Blog posts are Markdown files in content/blog/<locale>/<slug>.md with a small
 * front matter block (title, description, date). A post can exist in some
 * languages only; hreflang lists the languages it has.
 */
export type Post = {
  locale: string;
  slug: string;
  title: string;
  description: string;
  date: string;
  minutes: number;
  html: string;
};

const ROOT = join(process.cwd(), 'content/blog');

function parse(locale: string, slug: string): Post {
  const raw = readFileSync(join(ROOT, locale, `${slug}.md`), 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`Front matter missing in ${locale}/${slug}.md`);
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split('\n')) {
    const i = line.indexOf(':');
    if (i > 0)
      meta[line.slice(0, i).trim()] = line
        .slice(i + 1)
        .trim()
        .replace(/^"(.*)"$/, '$1');
  }
  const body = m[2]!;
  const words = body.split(/\s+/).filter(Boolean).length;
  return {
    locale,
    slug,
    title: meta.title ?? slug,
    description: meta.description ?? '',
    date: meta.date ?? '1970-01-01',
    minutes: Math.max(1, Math.round(words / 220)),
    html: marked.parse(body, { async: false }) as string,
  };
}

export function postsIn(locale: string): Post[] {
  const dir = join(ROOT, locale);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => parse(locale, f.replace(/\.md$/, '')))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function getPost(locale: string, slug: string): Post | null {
  return existsSync(join(ROOT, locale, `${slug}.md`)) ? parse(locale, slug) : null;
}

/** Languages a post is written in. */
export function postLocales(slug: string): string[] {
  return locales.filter((l) => existsSync(join(ROOT, l, `${slug}.md`)));
}

export function allPosts(): Post[] {
  return locales.flatMap((l) => postsIn(l));
}
