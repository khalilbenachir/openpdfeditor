import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { HeaderAccount, PaywallBanner } from '@/account/HeaderAccount';
import { LanguageSwitcher } from './LanguageSwitcher';
import { LogoMark, Wordmark } from './Logo';

export async function SiteHeader({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'site' });
  const nav = 'rounded-md px-2 py-2 text-[15px] font-semibold hover:text-brand-blue';
  return (
    <header className="border-b border-[#E6E3DD] bg-white">
      <PaywallBanner />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-brand-ink focus:px-4 focus:py-2 focus:text-white"
      >
        {t('skip')}
      </a>
      <div className="mx-auto flex min-h-[70px] max-w-[1200px] flex-wrap items-center gap-x-8 gap-y-2 px-6">
        <Link
          href={`/${locale}`}
          className="flex items-center gap-1.5 text-[26px] text-brand-ink"
          aria-label={t('home')}
        >
          <LogoMark animate />
          <Wordmark />
        </Link>
        <nav
          aria-label={t('mainNav')}
          className="flex flex-wrap gap-x-5 max-md:order-last max-md:w-full max-md:pb-2"
        >
          <Link className={nav} href={`/${locale}#tools`}>
            {t('nav.tools')}
          </Link>
          <Link className={nav} href={`/${locale}#features`}>
            {t('nav.features')}
          </Link>
          <Link className={nav} href={`/${locale}/privacy`}>
            {t('nav.privacy')}
          </Link>
          <Link className={nav} href={`/${locale}/pricing`}>
            {t('nav.pricing')}
          </Link>
          <Link className={nav} href={`/${locale}/blog`}>
            {t('nav.blog')}
          </Link>
        </nav>
        <div className="ms-auto flex items-center gap-2 py-3">
          <LanguageSwitcher />
          <HeaderAccount />
          <Link
            href={`/${locale}/edit-pdf`}
            className="rounded-md bg-brand-blue px-4 py-2.5 text-[15px] font-bold text-white transition-colors hover:bg-brand-blue-dark"
          >
            {t('cta')}
          </Link>
        </div>
      </div>
    </header>
  );
}
