import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SOURCE_URL } from '@/site/config';
import { pageMetadata } from '@/site/seo';
import { SiteFooter } from '@/site/SiteFooter';
import { SiteHeader } from '@/site/SiteHeader';

type Props = { params: Promise<{ locale: string }> };

/** Change this date when the policy changes. */
const UPDATED = new Date('2026-12-14T16:00:00Z');

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'privacyPage' });
  return pageMetadata({
    locale,
    path: '/privacy',
    title: t('metaTitle'),
    description: t('metaDescription'),
    image: `/og/${locale}/privacy.png`,
  });
}

const SECTIONS = ['device', 'drafts', 'server', 'data', 'services', 'account', 'source'] as const;

export default async function PrivacyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'privacyPage' });
  return (
    <>
      <SiteHeader locale={locale} />
      <main id="main" className="mx-auto max-w-[760px] px-6 py-16">
        <h1 className="font-display text-5xl font-black tracking-tight">{t('title')}</h1>
        <p className="mt-3 text-sm text-brand-muted">{t('updated', { date: UPDATED })}</p>
        <div className="ope-prose mt-8">
          <p>{t('intro')}</p>
          {SECTIONS.map((s) => (
            <section key={s}>
              <h2>{t(`${s}Title`)}</h2>
              <p>{t(`${s}Body`)}</p>
            </section>
          ))}
          <p>
            <a href={SOURCE_URL} rel="noopener">
              {t('sourceLink')}
            </a>
          </p>
        </div>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
