import { use } from 'react';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { OPS_SCHEMA_VERSION } from '@ope/pdf-ops/schema';

export default function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations('home');

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-start justify-center gap-4 px-6">
      <h1 className="font-display text-5xl font-extrabold tracking-tight">{t('title')}</h1>
      <p className="sr-only" data-ops-schema={OPS_SCHEMA_VERSION} />
    </main>
  );
}
