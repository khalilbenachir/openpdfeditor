import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { postsIn } from '@/site/blog';
import { pageMetadata } from '@/site/seo';
import { SiteFooter } from '@/site/SiteFooter';
import { SiteHeader } from '@/site/SiteHeader';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'blog' });
  return pageMetadata({
    locale,
    path: '/blog',
    title: t('metaTitle'),
    description: t('metaDescription'),
    image: `/og/${locale}/blog.png`,
  });
}

export default async function BlogIndex({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'blog' });
  const own = postsIn(locale);
  const posts = own.length ? own : postsIn('en');
  return (
    <>
      <SiteHeader locale={locale} />
      <main
        id="main"
        className="mx-auto flex min-h-[60dvh] max-w-[900px] flex-col gap-10 px-6 py-20"
      >
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-5xl font-black tracking-tight">{t('title')}</h1>
          <p className="text-lg text-brand-muted">{t('subtitle')}</p>
        </div>
        {!own.length && posts.length > 0 && <p className="text-brand-muted">{t('empty')}</p>}
        <ul className="flex flex-col gap-4">
          {posts.map((p) => (
            <li key={p.slug} lang={p.locale}>
              <article className="ope-lift relative flex flex-col gap-2 rounded-[10px] border border-brand-line bg-white p-6">
                <h2 className="font-display text-2xl font-extrabold tracking-tight">
                  <Link
                    href={`/${p.locale}/blog/${p.slug}`}
                    className="after:absolute after:inset-0"
                  >
                    {p.title}
                  </Link>
                </h2>
                <p className="leading-relaxed text-brand-muted">{p.description}</p>
                <p className="text-sm text-brand-muted">
                  <time dateTime={p.date}>
                    {t('published', { date: new Date(`${p.date}T12:00:00Z`) })}
                  </time>{' '}
                  · {t('minutes', { count: p.minutes })}
                </p>
              </article>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
