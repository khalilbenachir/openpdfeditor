import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { pageMetadata } from '@/site/seo';
import { SiteFooter } from '@/site/SiteFooter';
import { SiteHeader } from '@/site/SiteHeader';

export type LocaleParams = { params: Promise<{ locale: string }> };

/** Title and description from `account.<page>`; pages other than pricing stay out of search. */
export function accountMetadata(page: 'pricing' | 'signin' | 'account' | 'checkout', path: string) {
  return async ({ params }: LocaleParams): Promise<Metadata> => {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: `account.${page}` });
    const meta = pageMetadata({
      locale,
      path,
      title: t('metaTitle'),
      description: t('metaDescription'),
      image: page === 'pricing' ? `/og/${locale}/pricing.png` : undefined,
    });
    return page === 'pricing' ? meta : { ...meta, robots: { index: false, follow: false } };
  };
}

export async function AccountShell({
  locale,
  children,
  wide,
}: {
  locale: string;
  children: ReactNode;
  wide?: boolean;
}) {
  setRequestLocale(locale);
  return (
    <>
      <SiteHeader locale={locale} />
      <main id="main" className={`mx-auto px-6 py-14 ${wide ? 'max-w-[1100px]' : 'max-w-[640px]'}`}>
        {children}
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
