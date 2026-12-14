import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { TOOL_PAGES } from '@/tools/list';
import { SOURCE_URL } from './config';
import { LanguageSwitcher } from './LanguageSwitcher';
import { LogoMark, Wordmark } from './Logo';

export async function SiteFooter({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'site' });
  const tAll = await getTranslations({ locale });
  const link = 'text-[15px] text-brand-muted hover:text-brand-blue';
  return (
    <footer className="border-t border-[#E6E3DD] bg-white">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-10 px-6 pt-14 pb-8">
        <div className="flex flex-wrap gap-10">
          <div className="flex flex-[1_1_260px] flex-col gap-3">
            <Link
              href={`/${locale}`}
              className="flex items-center gap-1.5 text-2xl"
              aria-label={t('home')}
            >
              <LogoMark size={28} />
              <Wordmark />
            </Link>
            <p className="max-w-72 text-[15px] leading-relaxed text-brand-muted">
              {t('footer.tagline')}
            </p>
          </div>
          <nav aria-label={t('footer.tools')} className="flex flex-[0_1_360px] flex-col gap-3">
            <h2 className="text-[15px] font-bold">{t('footer.tools')}</h2>
            <ul className="grid grid-cols-2 gap-x-6 gap-y-3">
              {TOOL_PAGES.map((tool) => (
                <li key={tool.id}>
                  <Link className={link} href={`/${locale}/${tool.slug}`}>
                    {tAll(`${tool.ns}.title`)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label={t('footer.company')} className="flex flex-[0_1_180px] flex-col gap-3">
            <h2 className="text-[15px] font-bold">{t('footer.company')}</h2>
            <ul className="flex flex-col gap-3">
              <li>
                <Link className={link} href={`/${locale}/blog`}>
                  {t('nav.blog')}
                </Link>
              </li>
              <li>
                <Link className={link} href={`/${locale}/privacy`}>
                  {t('nav.privacy')}
                </Link>
              </li>
              <li>
                <a className={link} href={SOURCE_URL} rel="noopener">
                  {t('footer.source')}
                </a>
              </li>
            </ul>
          </nav>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E3DD] pt-6 text-sm text-brand-muted">
          <p>
            {t('footer.rights', { year: new Date().getFullYear() })} · {t('footer.license')}
          </p>
          <LanguageSwitcher up />
        </div>
      </div>
    </footer>
  );
}
