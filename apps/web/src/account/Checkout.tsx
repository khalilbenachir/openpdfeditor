'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

/** Paddle.js client-side token (live_... or test_...) and environment. */
const TOKEN = process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ?? '';
const SANDBOX = (process.env.NEXT_PUBLIC_PADDLE_ENV ?? 'sandbox') === 'sandbox';
const SCRIPT = 'https://cdn.paddle.com/paddle/v2/paddle.js';

type PaddleGlobal = {
  Environment: { set: (env: 'sandbox') => void };
  Initialize: (o: {
    token: string;
    checkout?: { settings?: { displayMode?: string; locale?: string; theme?: string } };
    eventCallback?: (e: { name?: string }) => void;
  }) => void;
};

/** Paddle's checkout language codes for ours. */
const PADDLE_LOCALE: Record<string, string> = {
  en: 'en',
  fr: 'fr',
  es: 'es',
  pt: 'pt',
  nl: 'nl',
  ar: 'ar',
};

/**
 * Paddle's checkout. The API makes a transaction and sends the browser here
 * with `?_ptxn=<id>`; Paddle.js sees it and opens the checkout over this page.
 * This page's address must be the default payment link in Paddle.
 */
export function Checkout() {
  const t = useTranslations('account.checkout');
  const locale = useLocale();
  const [state, setState] = useState<'loading' | 'open' | 'missing' | 'failed'>('loading');

  useEffect(() => {
    if (!TOKEN || !new URLSearchParams(window.location.search).get('_ptxn')) {
      setState('missing');
      return;
    }
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => {
      const P = (window as unknown as { Paddle?: PaddleGlobal }).Paddle;
      if (!P) return setState('failed');
      if (SANDBOX) P.Environment.set('sandbox');
      P.Initialize({
        token: TOKEN,
        checkout: {
          settings: {
            displayMode: 'overlay',
            theme: 'light',
            locale: PADDLE_LOCALE[locale] ?? 'en',
          },
        },
        eventCallback: (e) => {
          if (e.name === 'checkout.completed')
            window.location.assign(`/${locale}/account?checkout=done`);
          if (e.name === 'checkout.closed') window.location.assign(`/${locale}/pricing`);
        },
      });
      setState('open');
    };
    s.onerror = () => setState('failed');
    document.head.append(s);
  }, [locale]);

  return (
    <div
      className="flex flex-col gap-4 rounded-2xl bg-white p-8 shadow-sm ring-1 ring-black/10"
      role="status"
    >
      <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('title')}</h1>
      <p className="text-black/70">
        {state === 'missing' ? t('missing') : state === 'failed' ? t('failed') : t('opening')}
      </p>
      <a
        className="self-start font-semibold text-brand-blue-dark underline"
        href={`/${locale}/pricing`}
      >
        {t('back')}
      </a>
    </div>
  );
}
