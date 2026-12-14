'use client';

import type { Denial } from '@ope/billing';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { askUse, loadMe } from './api';

/**
 * The paywall as the tools see it: `gate()` before a tool applies its changes,
 * and `show()` when a server job comes back refused. The dialog's links open in
 * a new tab so the files on this page stay where they are.
 */
export function usePaywall(): {
  gate: (tool: string, maxBytes: number) => Promise<boolean>;
  show: (reason: Denial) => void;
  dialog: ReactNode;
} {
  const [reason, setReason] = useState<Denial | null>(null);

  const gate = useCallback(async (tool: string, maxBytes: number) => {
    const d = await askUse(tool, maxBytes).catch(() => ({ ok: true as const }));
    if (!d.ok) setReason(d.reason);
    return d.ok;
  }, []);

  // Coming back from the sign-in or pricing tab: ask again who is signed in.
  useEffect(() => {
    if (!reason) return;
    const onFocus = () => void loadMe(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reason]);

  return {
    gate,
    show: setReason,
    dialog: reason ? <PaywallDialog reason={reason} onClose={() => setReason(null)} /> : null,
  };
}

const KEY: Record<Denial, string> = {
  'sign-in': 'signIn',
  upgrade: 'upgrade',
  'too-big': 'tooBig',
  'daily-limit': 'daily',
  'monthly-limit': 'monthly',
};

function PaywallDialog({ reason, onClose }: { reason: Denial; onClose: () => void }) {
  const t = useTranslations('account.paywall');
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const k = KEY[reason];
  const next = typeof window === 'undefined' ? '' : window.location.pathname;
  const primary =
    reason === 'sign-in'
      ? { href: `/${locale}/signin?next=${encodeURIComponent(next)}`, label: t('signInButton') }
      : reason === 'upgrade'
        ? { href: `/${locale}/pricing`, label: t('plansButton') }
        : null;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="paywall-title"
      data-testid="paywall"
      className="m-auto w-[min(92vw,440px)] rounded-2xl bg-white p-0 shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-4 p-7">
        <h2 id="paywall-title" className="font-display text-2xl font-extrabold tracking-tight">
          {t(`${k}Title`)}
        </h2>
        <p className="text-black/75">{t(`${k}Body`)}</p>
        {primary && <p className="text-sm text-black/60">{t('comeBack')}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="min-h-11 rounded-md px-4 font-semibold hover:bg-black/5"
            onClick={() => ref.current?.close()}
          >
            {t('close')}
          </button>
          {primary && (
            <a
              href={primary.href}
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-11 items-center rounded-md bg-brand-blue px-5 font-bold text-white hover:bg-brand-blue-dark"
            >
              {primary.label}
            </a>
          )}
        </div>
      </div>
    </dialog>
  );
}
