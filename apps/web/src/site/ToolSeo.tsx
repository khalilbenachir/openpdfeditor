import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { RELATED, toolPage, type ToolPageId } from '@/tools/list';
import { Faq } from './Faq';
import { SITE_NAME } from './config';
import { jsonLd, pageUrl } from './seo';
import { ToolIcon } from './ToolIcon';

/** The text under each tool: what it does, how to use it, questions, related tools. */
export async function ToolSeo({ locale, id }: { locale: string; id: ToolPageId }) {
  const tool = toolPage(id);
  const tAll = await getTranslations({ locale });
  const t = await getTranslations({ locale, namespace: `seo.${id}` });
  const ts = await getTranslations({ locale, namespace: 'site' });
  const title = tAll(`${tool.ns}.title`);
  const steps = [t('step1'), t('step2'), t('step3')];
  const faq = [
    { q: t('q1'), a: t('a1') },
    { q: t('q2'), a: t('a2') },
  ];
  const url = pageUrl(locale, `/${tool.slug}`);

  const structured = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: `${title} · ${SITE_NAME}`,
      url,
      description: t('intro'),
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any (web browser)',
      inLanguage: locale,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: SITE_NAME, item: pageUrl(locale, '') },
        { '@type': 'ListItem', position: 2, name: title, item: url },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: t('howTitle'),
      step: steps.map((text, i) => ({ '@type': 'HowToStep', position: i + 1, text })),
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

  return (
    <div className="border-t border-[#E6E3DD] bg-white" data-testid="tool-seo">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} />
      <div className="mx-auto flex max-w-[900px] flex-col gap-14 px-6 py-20">
        <section className="flex flex-col gap-4">
          <p className="text-lg leading-relaxed">{t('intro')}</p>
          <p
            className={`flex items-center gap-2 self-start rounded-full px-3 py-1.5 text-sm font-semibold ${
              tool.onDevice
                ? 'bg-brand-blue-soft text-brand-blue-dark'
                : 'bg-brand-orange-soft text-[#A8380F]'
            }`}
            data-testid="privacy-claim"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3ZM8.5 12l2.5 2.5 4.5-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {ts(tool.onDevice ? 'onDevice' : 'onServer')}
          </p>
        </section>

        <section aria-labelledby="how-title" className="flex flex-col gap-6">
          <h2 id="how-title" className="font-display text-3xl font-black tracking-tight">
            {t('howTitle')}
          </h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={i} className="flex flex-col gap-3 rounded-[10px] bg-brand-paper p-6">
                <span
                  aria-hidden="true"
                  className="grid h-9 w-9 place-items-center rounded-full bg-brand-blue font-display font-extrabold text-white"
                >
                  {i + 1}
                </span>
                <span className="leading-relaxed">{s}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="faq-title" className="flex flex-col gap-4">
          <h2 id="faq-title" className="font-display text-3xl font-black tracking-tight">
            {ts('faq')}
          </h2>
          <Faq items={faq} />
        </section>

        <nav aria-labelledby="related-title" className="flex flex-col gap-5">
          <h2 id="related-title" className="font-display text-3xl font-black tracking-tight">
            {ts('related')}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {RELATED[id].map((rid) => {
              const r = toolPage(rid);
              return (
                <li key={rid}>
                  <Link
                    href={`/${locale}/${r.slug}`}
                    className="ope-lift flex items-center gap-3 rounded-lg border border-brand-line bg-white px-4 py-3"
                  >
                    <ToolIcon id={rid} size={26} className="ope-icon" />
                    <span className="flex flex-col">
                      <span className="font-bold">{tAll(`${r.ns}.title`)}</span>
                      <span className="text-sm text-brand-muted">{tAll(`seo.${rid}.short`)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
