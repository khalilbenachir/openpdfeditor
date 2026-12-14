'use client';

import type { PublicPlans } from '@ope/billing';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { getPlans, useMe } from './api';

/** "Sign in" or "Account" in the site header. Nothing until we know, to avoid a flash. */
export function HeaderAccount() {
  const t = useTranslations('account.header');
  const locale = useLocale();
  const me = useMe();
  const cls = 'rounded-md px-2 py-2 text-[15px] font-semibold hover:text-brand-blue';
  if (!me) return <span className="inline-block w-16" aria-hidden="true" />;
  return me.user ? (
    <a className={cls} href={`/${locale}/account`} data-testid="header-account">
      {t('account')}
    </a>
  ) : (
    <a className={cls} href={`/${locale}/signin`} data-testid="header-signin">
      {t('signIn')}
    </a>
  );
}

/** While the paywall is `soft`: a line above the header with the date the open period ends. */
export function PaywallBanner() {
  const t = useTranslations('account.banner');
  const format = useFormatter();
  const locale = useLocale();
  const [plans, setPlans] = useState<PublicPlans | null>(null);
  useEffect(() => {
    void getPlans()
      .then(setPlans)
      .catch(() => setPlans(null));
  }, []);
  if (plans?.paywall.mode !== 'soft') return null;
  const ends = plans.paywall.endsAt;
  return (
    <div
      className="bg-brand-ink px-6 py-2 text-center text-sm text-white"
      data-testid="paywall-banner"
    >
      {ends
        ? t('withDate', {
            date: format.dateTime(new Date(`${ends}T00:00:00Z`), {
              dateStyle: 'long',
              timeZone: 'UTC',
            }),
          })
        : t('noDate')}{' '}
      <a className="font-semibold underline" href={`/${locale}/pricing`}>
        {t('link')}
      </a>
    </div>
  );
}
