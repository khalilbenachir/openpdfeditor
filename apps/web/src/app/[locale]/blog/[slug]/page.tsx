import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { allPosts, getPost, postLocales } from '@/site/blog';
import { SITE_NAME, SITE_URL } from '@/site/config';
import { jsonLd, pageMetadata, pageUrl } from '@/site/seo';
import { SiteFooter } from '@/site/SiteFooter';
import { SiteHeader } from '@/site/SiteHeader';

type Props = { params: Promise<{ locale: string; slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return allPosts().map((p) => ({ locale: p.locale, slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const post = getPost(locale, slug);
  if (!post) return {};
  return {
    ...pageMetadata({
      locale,
      path: `/blog/${slug}`,
      title: `${post.title} · ${SITE_NAME}`,
      description: post.description,
      image: `/og/${locale}/home.png`,
      available: postLocales(slug),
      type: 'article',
    }),
  };
}

export default async function PostPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const post = getPost(locale, slug);
  if (!post) notFound();
  const t = await getTranslations({ locale, namespace: 'blog' });
  const structured = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    inLanguage: locale,
    mainEntityOfPage: pageUrl(locale, `/blog/${slug}`),
    author: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    publisher: { '@type': 'Organization', name: SITE_NAME, logo: `${SITE_URL}/icons/512.png` },
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} />
      <SiteHeader locale={locale} />
      <main id="main" className="mx-auto max-w-[760px] px-6 py-16">
        <Link
          href={`/${locale}/blog`}
          className="text-sm font-semibold text-brand-blue-dark hover:underline"
        >
          {t('back')}
        </Link>
        <article className="mt-6">
          <h1 className="font-display text-[clamp(32px,4vw,48px)] leading-[1.1] font-black tracking-tight">
            {post.title}
          </h1>
          <p className="mt-4 text-sm text-brand-muted">
            <time dateTime={post.date}>
              {t('published', { date: new Date(`${post.date}T12:00:00Z`) })}
            </time>{' '}
            · {t('minutes', { count: post.minutes })}
          </p>
          {/* Our own Markdown files, written by us: safe to render as HTML. */}
          <div className="ope-prose mt-8" dangerouslySetInnerHTML={{ __html: post.html }} />
        </article>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
