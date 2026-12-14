import { use } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { OPS_SCHEMA_VERSION } from '@ope/pdf-ops/schema';
import { TOOL_PAGES } from '@/tools/list';

export default function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations();

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-8 px-6 py-12">
      <h1 className="font-display text-5xl font-extrabold tracking-tight">{t('home.title')}</h1>
      <nav aria-label={t('home.tools')}>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TOOL_PAGES.map((tool) => (
            <li key={tool.id}>
              <Link
                href={`/${locale}/${tool.slug}`}
                className="flex h-full flex-col gap-1 rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 hover:ring-brand-blue"
              >
                <span className="font-semibold text-brand-blue">{t(`${tool.ns}.title`)}</span>
                <span className="text-sm text-black/70">{t(`${tool.ns}.subtitle`)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <p className="sr-only" data-ops-schema={OPS_SCHEMA_VERSION} />
    </main>
  );
}
