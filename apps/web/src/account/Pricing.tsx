'use client';

import { DEFAULT_PLANS, type Interval, type Limits, type PublicPlans } from '@ope/billing';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { AccountError, checkout, getPlans, useMe } from './api';

/** Shows the defaults first (and to search engines), then what the API says. */
export function Pricing() {
  const t = useTranslations('account.pricing');
  const locale = useLocale();
  const me = useMe();
  const [data, setData] = useState<PublicPlans>({
    paywall: { mode: 'off', endsAt: null },
    plans: DEFAULT_PLANS,
    provider: 'paddle',
    canBuy: true,
  });
  const [interval, setPeriod] = useState<Interval>('month');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getPlans()
      .then(setData)
      .catch(() => undefined);
  }, []);

  const buy = async () => {
    setError(null);
    if (!me?.user) {
      window.location.href = `/${locale}/signin?next=${encodeURIComponent(`/${locale}/pricing`)}`;
      return;
    }
    setBusy(true);
    try {
      const { url } = await checkout(interval, locale);
      window.location.href = url;
    } catch (e) {
      setBusy(false);
      setError(
        t(e instanceof AccountError && e.code === 'already-subscribed' ? 'already' : 'failed'),
      );
    }
  };

  const { plans } = data;
  const onPro = me?.user?.plan === 'pro';
  const price = plans.pro.price[interval] ?? '';

  return (
    <div className="mt-10 flex flex-col gap-6">
      {data.paywall.mode !== 'on' && (
        <p
          className="mx-auto max-w-xl rounded-lg bg-brand-blue-soft px-4 py-3 text-center"
          data-testid="launch-note"
        >
          {t('launchNote')}
        </p>
      )}
      <div
        role="radiogroup"
        aria-label={t('billingPeriod')}
        className="mx-auto inline-flex rounded-full bg-white p-1 ring-1 ring-black/10"
      >
        {(['month', 'year'] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={interval === i}
            onClick={() => setPeriod(i)}
            className={`min-h-10 rounded-full px-5 font-semibold ${interval === i ? 'bg-brand-ink text-white' : 'hover:bg-black/5'}`}
          >
            {t(i === 'month' ? 'monthly' : 'yearly')}
          </button>
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <PlanCard
          name={t('basic.name')}
          tagline={t('basic.tagline')}
          price={<span className="text-2xl font-bold">{t('basic.price')}</span>}
          limits={plans.basic.limits}
          action={
            me?.user ? (
              <p className="min-h-12 py-3 text-center font-semibold text-black/60">
                {onPro ? t('included') : t('current')}
              </p>
            ) : (
              <a
                className={secondaryBtn}
                href={`/${locale}/signin?next=${encodeURIComponent(`/${locale}/pricing`)}`}
              >
                {t('basic.cta')}
              </a>
            )
          }
        />
        <PlanCard
          highlight
          name={t('pro.name')}
          tagline={t('pro.tagline')}
          price={
            <span>
              <span className="text-4xl font-black" data-testid="pro-price">
                {price}
              </span>{' '}
              <span className="text-black/60">
                {t(interval === 'month' ? 'perMonth' : 'perYear')}
              </span>
            </span>
          }
          limits={plans.pro.limits}
          action={
            onPro ? (
              <a className={secondaryBtn} href={`/${locale}/account`}>
                {t('current')}
              </a>
            ) : (
              <button
                type="button"
                className={primaryBtn}
                disabled={busy || !data.canBuy}
                onClick={() => void buy()}
                data-testid="buy-pro"
              >
                {data.canBuy ? t('pro.cta') : t('soon')}
              </button>
            )
          }
        />
      </div>
      {error && (
        <p role="alert" className="text-center font-semibold text-red-700">
          {error}
        </p>
      )}
      <p className="text-center text-sm text-black/60">{t('taxNote')}</p>
    </div>
  );
}

const primaryBtn =
  'inline-flex min-h-12 w-full items-center justify-center rounded-md bg-brand-orange-strong px-5 font-bold text-white hover:brightness-95 disabled:opacity-60';
const secondaryBtn =
  'inline-flex min-h-12 w-full items-center justify-center rounded-md px-5 font-bold ring-1 ring-black/20 hover:bg-black/5';

function PlanCard({
  name,
  tagline,
  price,
  limits,
  action,
  highlight,
}: {
  name: string;
  tagline: string;
  price: React.ReactNode;
  limits: Limits;
  action: React.ReactNode;
  highlight?: boolean;
}) {
  const t = useTranslations('account.limits');
  const items = [
    limits.filesPerDay === null ? t('filesUnlimited') : t('filesPerDay', { n: limits.filesPerDay }),
    t('maxFile', { n: limits.maxFileMb }),
    limits.serverJobsPerMonth === null
      ? t('serverUnlimited')
      : t('serverPerMonth', { n: limits.serverJobsPerMonth }),
    limits.storageMb > 0
      ? limits.storageMb >= 1000
        ? t('storageGb', { n: Math.round(limits.storageMb / 100) / 10 })
        : t('storageMb', { n: limits.storageMb })
      : t('noStorage'),
  ];
  return (
    <section
      aria-label={name}
      className={`flex flex-col gap-5 rounded-2xl bg-white p-8 shadow-sm ${highlight ? 'ring-2 ring-brand-blue' : 'ring-1 ring-black/10'}`}
    >
      <div>
        <h2 className="font-display text-2xl font-extrabold">{name}</h2>
        <p className="mt-1 text-black/70">{tagline}</p>
      </div>
      <div>{price}</div>
      <ul className="flex flex-1 flex-col gap-2">
        {items.map((s) => (
          <li key={s} className="flex gap-2">
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-brand-blue"
            >
              <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
            {s}
          </li>
        ))}
      </ul>
      {action}
    </section>
  );
}
