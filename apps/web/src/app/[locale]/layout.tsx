import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { directionOf, routing } from '@/i18n/routing';
import { Tooltips } from '@/components/Tooltips';
import { ServiceWorker } from '@/site/ServiceWorker';
import '../globals.css';

export const viewport: Viewport = { themeColor: '#1D5BFF' };

export const metadata: Metadata = {
  applicationName: 'OpenPDFEditor',
  appleWebApp: { capable: true, title: 'OpenPDFEditor', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <html lang={locale} dir={directionOf(locale)}>
      <body className="bg-brand-paper font-sans text-brand-ink">
        <NextIntlClientProvider>
          {children}
          <ServiceWorker />
        </NextIntlClientProvider>
        <Tooltips />
      </body>
    </html>
  );
}
