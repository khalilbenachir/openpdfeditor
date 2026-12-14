'use client';

import type { Entitlements, Me } from '@ope/billing';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatBytes } from '@/tools/files';
import {
  cancelPlan,
  deleteAccount,
  deleteFile,
  getEntitlements,
  listFiles,
  loadMe,
  portal,
  resumePlan,
  setMe,
  signOut,
  useMe,
  type FileList,
} from './api';

const section = 'flex flex-col gap-4 rounded-2xl bg-white p-7 shadow-sm ring-1 ring-black/10';
const h2 = 'font-display text-2xl font-extrabold tracking-tight';
const btn =
  'inline-flex min-h-11 items-center justify-center rounded-md px-4 font-semibold ring-1 ring-black/20 hover:bg-black/5 disabled:opacity-60';
const primary =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-brand-blue px-5 font-bold text-white hover:bg-brand-blue-dark';

export function AccountPage() {
  const t = useTranslations('account.account');
  const locale = useLocale();
  const me = useMe();
  const [waiting, setWaiting] = useState(false);

  // Back from checkout: the payment provider tells us in a moment; ask a few times.
  useEffect(() => {
    if (!me?.user || new URLSearchParams(window.location.search).get('checkout') !== 'done') return;
    if (me.user.plan === 'pro') {
      setWaiting(false);
      return;
    }
    setWaiting(true);
    let tries = 0;
    const id = window.setInterval(() => {
      if (++tries > 15) {
        window.clearInterval(id);
        setWaiting(false);
      }
      void loadMe(true);
    }, 2000);
    return () => window.clearInterval(id);
  }, [me?.user]);

  if (!me) return <p role="status">{t('loading')}</p>;
  if (!me.user)
    return (
      <div className={`${section} mx-auto max-w-[560px]`}>
        <h1 className={h2}>{t('signedOutTitle')}</h1>
        <p className="text-black/70">{t('signedOutBody')}</p>
        <a
          className={`${primary} self-start`}
          href={`/${locale}/signin?next=${encodeURIComponent(`/${locale}/account`)}`}
        >
          {t('signIn')}
        </a>
      </div>
    );

  const user = me.user;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-black tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-black/70" data-testid="account-email">
            {user.email}
          </p>
        </div>
        <button
          type="button"
          className={btn}
          onClick={() => void signOut().then(() => window.location.assign(`/${locale}`))}
        >
          {t('signOut')}
        </button>
      </div>
      {waiting && (
        <p role="status" className="rounded-lg bg-brand-blue-soft px-4 py-3 font-semibold">
          {t('activating')}
        </p>
      )}
      {user.plan === 'pro' &&
        new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get(
          'checkout',
        ) === 'done' && (
          <p
            role="status"
            className="rounded-lg bg-green-50 px-4 py-3 font-semibold text-green-900"
          >
            {t('thanks')}
          </p>
        )}
      <div className="grid gap-6 lg:grid-cols-2">
        <PlanSection user={user} />
        <UsageSection />
      </div>
      <FilesSection />
      <DeleteSection />
    </div>
  );
}

function PlanSection({ user }: { user: Me }) {
  const t = useTranslations('account.account');
  const locale = useLocale();
  const format = useFormatter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const sub = user.subscription;
  const date = sub?.periodEnd
    ? format.dateTime(new Date(sub.periodEnd), { dateStyle: 'long' })
    : '';

  const act = async (f: () => Promise<Me | void>) => {
    setBusy(true);
    setError(false);
    try {
      const m = await f();
      if (m) setMe(m);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const openPortal = () =>
    act(async () => {
      const { url } = await portal();
      if (url) window.location.href = url;
      else throw new Error('no portal');
    });

  return (
    <section className={section} aria-labelledby="plan-title">
      <h2 id="plan-title" className={h2}>
        {t('planTitle')}
      </h2>
      <p className="text-lg">
        <span className="font-bold" data-testid="plan-name">
          {t(user.plan === 'pro' ? 'planPro' : 'planBasic')}
        </span>
        {sub && user.plan === 'pro' && (
          <span className="text-black/70">
            {' · '}
            {t(sub.interval === 'year' ? 'billedYearly' : 'billedMonthly')}
          </span>
        )}
      </p>
      {sub && user.plan === 'pro' && (
        <p data-testid="plan-status">
          {sub.cancelAtPeriodEnd
            ? t('endsOn', { date })
            : sub.status === 'past_due'
              ? t('pastDue')
              : t('renewsOn', { date })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {user.plan !== 'pro' && (
          <a className={primary} href={`/${locale}/pricing`}>
            {t('seePlans')}
          </a>
        )}
        {sub && user.plan === 'pro' && !sub.cancelAtPeriodEnd && (
          <button
            type="button"
            className={btn}
            disabled={busy}
            onClick={() => void act(cancelPlan)}
            data-testid="cancel-plan"
          >
            {t('cancel')}
          </button>
        )}
        {sub && user.plan === 'pro' && sub.cancelAtPeriodEnd && (
          <button
            type="button"
            className={btn}
            disabled={busy}
            onClick={() => void act(resumePlan)}
            data-testid="resume-plan"
          >
            {t('resume')}
          </button>
        )}
        {sub && (
          <button type="button" className={btn} disabled={busy} onClick={() => void openPortal()}>
            {t('invoices')}
          </button>
        )}
      </div>
      {sub && user.plan === 'pro' && !sub.cancelAtPeriodEnd && (
        <p className="text-sm text-black/60">{t('cancelNote')}</p>
      )}
      {error && (
        <p role="alert" className="font-semibold text-red-700">
          {t('actionFailed')}
        </p>
      )}
    </section>
  );
}

function UsageSection() {
  const t = useTranslations('account.account');
  const [e, setE] = useState<Entitlements | null>(null);
  useEffect(() => {
    void getEntitlements()
      .then(setE)
      .catch(() => setE(null));
  }, []);
  if (!e) return <section className={section} aria-busy="true" />;
  const lim = e.limits;
  return (
    <section className={section} aria-labelledby="usage-title">
      <h2 id="usage-title" className={h2}>
        {t('usageTitle')}
      </h2>
      {e.paywall.mode !== 'on' ? (
        <p data-testid="usage-open">{t('usageOpen')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5" data-testid="usage">
          <li>
            {lim.filesPerDay === null
              ? t('usageFilesUnlimited', { used: e.usage.filesToday })
              : t('usageFiles', { used: e.usage.filesToday, limit: lim.filesPerDay })}
          </li>
          <li>
            {lim.serverJobsPerMonth === null
              ? t('usageServerUnlimited', { used: e.usage.serverJobsThisMonth })
              : t('usageServer', {
                  used: e.usage.serverJobsThisMonth,
                  limit: lim.serverJobsPerMonth,
                })}
          </li>
          <li>{t('usageMaxFile', { n: lim.maxFileMb })}</li>
        </ul>
      )}
    </section>
  );
}

function FilesSection() {
  const t = useTranslations('account.account');
  const locale = useLocale();
  const format = useFormatter();
  const [list, setList] = useState<FileList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    void listFiles()
      .then(setList)
      .catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  return (
    <section className={section} aria-labelledby="files" id="files-section">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="files" className={h2}>
          {t('filesTitle')}
        </h2>
        {list && list.limitBytes > 0 && (
          <p className="text-sm text-black/60">
            {t('storage', {
              used: formatBytes(list.usedBytes, locale),
              limit: formatBytes(list.limitBytes, locale),
            })}
          </p>
        )}
      </div>
      {failed && <p role="alert">{t('filesFailed')}</p>}
      {list && list.files.length === 0 && (
        <p className="text-black/70">{list.limitBytes > 0 ? t('filesEmpty') : t('filesUpgrade')}</p>
      )}
      {list && list.files.length > 0 && (
        <ul className="divide-y divide-black/10" data-testid="file-list">
          {list.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{f.name}</span>
                <span className="text-sm text-black/60">
                  {formatBytes(f.size, locale)} ·{' '}
                  {format.dateTime(new Date(f.createdAt), { dateStyle: 'medium' })}
                </span>
              </span>
              <a className={btn} href={f.url} download={f.name}>
                {t('download')}
              </a>
              <button
                type="button"
                className={btn}
                aria-label={t('deleteFile', { name: f.name })}
                onClick={() => void deleteFile(f.id).then(load)}
              >
                {t('delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DeleteSection() {
  const t = useTranslations('account.account');
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className={section} aria-labelledby="delete-title">
      <h2 id="delete-title" className={h2}>
        {t('deleteTitle')}
      </h2>
      <p className="text-black/70">{t('deleteBody')}</p>
      <button
        type="button"
        className={`${btn} self-start text-red-700`}
        onClick={() => ref.current?.showModal()}
      >
        {t('deleteButton')}
      </button>
      <dialog
        ref={ref}
        aria-labelledby="delete-confirm"
        className="m-auto w-[min(92vw,440px)] rounded-2xl bg-white p-7 shadow-xl backdrop:bg-black/40"
      >
        <h3 id="delete-confirm" className="font-display text-xl font-extrabold">
          {t('deleteConfirmTitle')}
        </h3>
        <p className="mt-2 text-black/75">{t('deleteConfirmBody')}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btn} onClick={() => ref.current?.close()}>
            {t('keep')}
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-md bg-red-700 px-4 font-bold text-white disabled:opacity-60"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void deleteAccount()
                .then(() => window.location.assign(`/${locale}`))
                .catch(() => setBusy(false));
            }}
          >
            {t('deleteForever')}
          </button>
        </div>
      </dialog>
    </section>
  );
}
