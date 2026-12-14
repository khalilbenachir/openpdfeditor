import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { OPS_SCHEMA_VERSION } from '@ope/pdf-ops/schema';
import { HeroDrop } from '@/site/HeroDrop';
import { SiteFooter } from '@/site/SiteFooter';
import { SiteHeader } from '@/site/SiteHeader';
import { ToolIcon } from '@/site/ToolIcon';
import { Faq } from '@/site/Faq';
import { SITE_NAME, SITE_URL, SOURCE_URL } from '@/site/config';
import { jsonLd, pageMetadata, pageUrl } from '@/site/seo';
import { TOOL_PAGES } from '@/tools/list';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'home' });
  return pageMetadata({
    locale,
    path: '',
    title: t('metaTitle'),
    description: t('metaDescription'),
    image: `/og/${locale}/home.png`,
  });
}

const FEATURES = [
  {
    key: 'text',
    bg: 'bg-brand-blue-soft',
    icon: (
      <>
        <path
          d="M6 3h20a2 2 0 0 1 2 2v22a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM9 9h14M9 14h8M9 19h8M9 24h14M20 12h4M22 12v9M20 21h4"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="8" y="12" width="8" height="4" rx="1" fill="#FF6B3D" />
      </>
    ),
  },
  {
    key: 'add',
    bg: 'bg-brand-orange-soft',
    icon: (
      <>
        <rect
          x="3"
          y="3"
          width="26"
          height="26"
          rx="3"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
        />
        <path
          d="M7 17h10v8H7v-8ZM19 7h6M22 4v6"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="11" cy="10" r="3" fill="#1D5BFF" />
      </>
    ),
  },
  {
    key: 'sign',
    bg: 'bg-brand-orange-soft',
    icon: (
      <>
        <path
          d="m18 4 10 10-9 5-4 7-11 2 2-11 7-4 5-9ZM18 4l3-2 9 9-2 3M4 28l10-10M9 29h20"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="15" cy="17" r="2.5" fill="#FF6B3D" />
      </>
    ),
  },
  {
    key: 'erase',
    bg: 'bg-brand-blue-soft',
    icon: (
      <>
        <path
          d="M18 3H7a2 2 0 0 0-2 2v22a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V12L18 3ZM18 3v9h9M10 8h4M10 24h5M19 24h3M8 16v-3h3M21 13h3v3M24 19v3h-3M11 22H8v-3"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="10" y="15" width="12" height="5" rx="1" fill="#1D5BFF" />
      </>
    ),
  },
] as const;

const STATS = [
  {
    key: 'click',
    icon: (
      <>
        <path
          d="M4 13 14 3h12a3 3 0 0 1 3 3v12L19 28a3 3 0 0 1-4 0L4 17a3 3 0 0 1 0-4ZM11 16l5 5 7-8"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="23" cy="9" r="2.5" fill="#FF6B3D" />
      </>
    ),
  },
  {
    key: 'install',
    icon: (
      <>
        <path
          d="M4 4h24v18H4V4ZM11 28h10M16 22v6M12 13l3 3 5-6"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="7" y="7" width="5" height="2" rx="1" fill="#1D5BFF" />
      </>
    ),
  },
  {
    key: 'hour',
    icon: (
      <>
        <path
          d="M3 8h16M8 8V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3M5 8l1 18a2 2 0 0 0 2 2h8M10 13v9M15 13v4M30 22a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM22 17v5l3 2"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="22" cy="22" r="1.5" fill="#FF6B3D" />
      </>
    ),
  },
  {
    key: 'open',
    icon: (
      <>
        <path
          d="M4 3h24a1 1 0 0 1 1 1v24a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM3 10h26M12 15l-5 5 5 5M20 15l5 5-5 5M18 14l-4 12"
          fill="none"
          stroke="#0E0F12"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="6" y="5" width="7" height="3" rx="1.5" fill="#1D5BFF" />
      </>
    ),
  },
] as const;

const FAQ_KEYS = ['watermark', 'existing', 'files', 'install', 'source'] as const;

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'home' });
  const tAll = await getTranslations({ locale });

  const faq = FAQ_KEYS.map((k) => ({ q: t(`faq.${k}.q`), a: t(`faq.${k}.a`) }));
  const structured = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/icons/512.png`,
      sameAs: [SOURCE_URL],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: pageUrl(locale, ''),
      inLanguage: locale,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: SITE_NAME,
      url: pageUrl(locale, ''),
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any (web browser)',
      inLanguage: locale,
      description: t('metaDescription'),
      featureList: TOOL_PAGES.map((tool) => tAll(`${tool.ns}.title`)),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map(({ q, a }) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ];

  const h2 = 'font-display text-[clamp(28px,3.2vw,40px)] font-black tracking-tight';
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} />
      <SiteHeader locale={locale} />
      <main id="main" className="bg-white">
        <section className="mx-auto flex max-w-[1200px] flex-col items-center gap-[18px] px-6 pt-20 pb-[88px] text-center max-sm:pt-12">
          <p className="ope-rise flex items-center gap-2 rounded-full border border-brand-line py-1.5 ps-2 pe-3.5 text-sm font-semibold text-brand-muted">
            <span className="ope-pulse rounded-full bg-brand-orange-strong px-2 py-0.5 text-xs font-extrabold text-white uppercase">
              {t('hero.badge')}
            </span>
            {t('hero.badgeText')}
          </p>
          <h1 className="max-w-[980px] font-display text-[clamp(38px,4.8vw,62px)] leading-[1.05] font-black tracking-[-0.035em] [:lang(ar)_&]:leading-[1.3] [:lang(ar)_&]:tracking-normal">
            {t('hero.title')}
          </h1>
          <p className="max-w-[680px] text-[clamp(17px,1.5vw,20px)] leading-relaxed text-brand-muted">
            {t('hero.subtitle')}
          </p>
          <div className="mt-8 w-full max-w-[1000px] rounded-[10px] border border-brand-line p-2 text-start">
            <HeroDrop />
          </div>
        </section>

        <section id="tools" aria-labelledby="tools-title" className="scroll-mt-4 bg-brand-paper">
          <div className="mx-auto flex max-w-[1200px] flex-col gap-9 px-6 pt-[72px] pb-[88px]">
            <h2 id="tools-title" className={`${h2} text-center`}>
              {t('toolsTitle')}
            </h2>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
              {TOOL_PAGES.map((tool) => (
                <li key={tool.id}>
                  <Link
                    href={`/${locale}/${tool.slug}`}
                    className="ope-lift flex h-full min-h-[84px] items-center gap-3.5 rounded-lg border border-brand-line bg-white px-5 py-4"
                  >
                    <ToolIcon id={tool.id} className="ope-icon" />
                    <span className="flex flex-col">
                      <span className="font-display text-lg font-bold">
                        {tAll(`${tool.ns}.title`)}
                      </span>
                      <span className="text-sm text-brand-muted">
                        {tAll(`seo.${tool.id}.short`)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          id="features"
          aria-labelledby="features-title"
          className="mx-auto flex max-w-[1200px] scroll-mt-4 flex-col gap-11 px-6 py-24"
        >
          <div className="flex flex-col items-center gap-3 text-center">
            <h2 id="features-title" className={h2}>
              {t('features.title')}
            </h2>
            <p className="text-lg text-brand-muted">{t('features.subtitle')}</p>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            {FEATURES.map((f) => (
              <div
                key={f.key}
                className="group flex flex-col gap-3.5 rounded-[10px] bg-brand-paper p-8 transition-[transform,background,box-shadow] duration-300 hover:-translate-y-1.5 hover:bg-white hover:shadow-[0_0_0_1px_#E0DCD3,0_20px_40px_-20px_rgba(14,15,18,.3)]"
              >
                <span
                  className={`grid h-[60px] w-[60px] place-items-center rounded-[10px] ${f.bg} transition-transform duration-300 group-hover:-rotate-6`}
                >
                  <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true">
                    {f.icon}
                  </svg>
                </span>
                <h3 className="mt-3 text-xl font-bold">{t(`features.${f.key}.title`)}</h3>
                <p className="leading-relaxed text-brand-muted">{t(`features.${f.key}.body`)}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="privacy-title" className="border-y border-[#E6E3DD]">
          <div className="mx-auto flex max-w-[1200px] flex-col items-center gap-12 px-6 py-24">
            <h2
              id="privacy-title"
              className="text-center font-display text-[clamp(30px,3.8vw,52px)] leading-[1.15] font-black tracking-[-0.035em]"
            >
              {t('privacy.title')}{' '}
              <span className="rounded-full bg-brand-orange-strong px-[.35em] whitespace-nowrap text-white">
                {t('privacy.highlight')}
              </span>
            </h2>
            <div className="grid w-full grid-cols-[repeat(auto-fit,minmax(240px,1fr))] overflow-hidden rounded-[10px] border border-brand-line">
              {STATS.map((s, i) => (
                <div
                  key={s.key}
                  className={`group p-8 ${i < STATS.length - 1 ? 'border-brand-line max-lg:border-b lg:border-e' : ''}`}
                >
                  <svg
                    width="36"
                    height="36"
                    viewBox="0 0 32 32"
                    aria-hidden="true"
                    className="transition-transform duration-300 group-hover:-translate-y-1 group-hover:scale-110"
                  >
                    {s.icon}
                  </svg>
                  <p className="mt-[18px] font-display text-5xl font-black tracking-[-0.04em]">
                    <bdi>{t(`privacy.${s.key}.value`)}</bdi>
                  </p>
                  <p className="mt-2 font-bold">{t(`privacy.${s.key}.label`)}</p>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-brand-muted">
                    {t(`privacy.${s.key}.body`)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section
          id="faq"
          aria-labelledby="faq-title"
          className="mx-auto flex max-w-[900px] scroll-mt-4 flex-col gap-5 px-6 py-24"
        >
          <h2 id="faq-title" className={`${h2} mb-3 text-center`}>
            {t('faq.title')}
          </h2>
          <Faq items={faq} />
        </section>

        <section aria-labelledby="cta-title" className="border-t border-[#E6E3DD] bg-brand-paper">
          <div className="mx-auto max-w-[1200px] px-6 py-24">
            <div className="flex flex-wrap items-center gap-14 rounded-[14px] border border-brand-line bg-white p-14 max-sm:p-7">
              <div className="flex flex-[1_1_420px] flex-col gap-5">
                <p className="self-start rounded bg-brand-blue-soft px-2.5 py-1 text-[13px] font-bold tracking-[.08em] text-brand-blue-dark uppercase">
                  {t('cta.kicker')}
                </p>
                <h2
                  id="cta-title"
                  className="font-display text-[clamp(32px,3.8vw,52px)] leading-[1.08] font-black tracking-[-0.035em]"
                >
                  {t('cta.title')}
                </h2>
                <p className="max-w-[460px] text-lg leading-relaxed text-brand-muted">
                  {t('cta.body')}
                </p>
                <ul className="mt-2 flex flex-col gap-3.5">
                  {(['check1', 'check2', 'check3'] as const).map((k) => (
                    <li key={k} className="flex items-center gap-3 text-[17px] font-semibold">
                      <svg
                        width="22"
                        height="22"
                        viewBox="0 0 22 22"
                        aria-hidden="true"
                        className="flex-none"
                      >
                        <circle cx="11" cy="11" r="11" fill="#FF6B3D" />
                        <path
                          d="M6.5 11.5l3 3 6-6.5"
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      {t(`cta.${k}`)}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex-[1_1_380px]">
                <HeroDrop variant="orange" />
              </div>
            </div>
          </div>
        </section>
        <p className="sr-only" data-ops-schema={OPS_SCHEMA_VERSION} />
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
