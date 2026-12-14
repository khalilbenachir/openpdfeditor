'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AccountError, googleUrl, setMe, signInEmail, useMe, verifyLink } from './api';

/** `next` from the address, if it is a path on this site. */
function nextFromUrl(): string | undefined {
  const n = new URLSearchParams(window.location.search).get('next');
  return n && /^\/(?![/\\])\S*$/.test(n) ? n : undefined;
}

const card = 'flex flex-col gap-5 rounded-2xl bg-white p-8 shadow-sm ring-1 ring-black/10';
const input =
  'min-h-12 w-full rounded-md border border-black/20 bg-white px-3 text-base focus:border-brand-blue';
const primary =
  'inline-flex min-h-12 items-center justify-center rounded-md bg-brand-blue px-5 font-bold text-white hover:bg-brand-blue-dark disabled:opacity-60';

export function SignIn() {
  const t = useTranslations('account.signin');
  const locale = useLocale();
  const me = useMe();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState(false);

  useEffect(() => {
    setGoogleError(new URLSearchParams(window.location.search).get('error') === 'google');
  }, []);

  if (me?.user)
    return (
      <div className={card}>
        <h1 className="font-display text-3xl font-extrabold tracking-tight">
          {t('already', { email: me.user.email })}
        </h1>
        <a className={primary} href={nextFromUrl() ?? `/${locale}/account`}>
          {t('continue')}
        </a>
      </div>
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setState('busy');
    try {
      await signInEmail(email.trim(), locale, nextFromUrl());
      setState('sent');
    } catch (err) {
      setState('idle');
      const code = err instanceof AccountError ? err.code : 'failed';
      setError(
        t(
          code === 'rate-limited'
            ? 'errors.tooMany'
            : code === 'bad-email'
              ? 'errors.badEmail'
              : code === 'offline'
                ? 'errors.offline'
                : 'errors.failed',
        ),
      );
    }
  };

  if (state === 'sent')
    return (
      <div className={card} role="status" data-testid="signin-sent">
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('sentTitle')}</h1>
        <p className="text-black/75">{t('sentBody', { email: email.trim() })}</p>
        <button
          type="button"
          className="self-start font-semibold text-brand-blue-dark underline"
          onClick={() => setState('idle')}
        >
          {t('otherEmail')}
        </button>
      </div>
    );

  return (
    <div className={card}>
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('title')}</h1>
        <p className="mt-2 text-black/70">{t('subtitle')}</p>
      </div>
      {googleError && (
        <p role="alert" className="font-semibold text-red-700">
          {t('errors.google')}
        </p>
      )}
      {me?.google && (
        <>
          <a
            className="inline-flex min-h-12 items-center justify-center gap-3 rounded-md font-semibold ring-1 ring-black/20 hover:bg-black/5"
            href={googleUrl(locale, nextFromUrl())}
          >
            <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6C12.3 13.6 17.6 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4 6.8-10 6.8-17.1z"
              />
              <path
                fill="#FBBC05"
                d="M10.4 28.8c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.8-6C.9 16.9 0 20.4 0 24.2s.9 7.3 2.6 10.6l7.8-6z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.4 0-11.7-4.1-13.6-9.7l-7.8 6C6.6 42.6 14.6 48 24 48z"
              />
            </svg>
            {t('google')}
          </a>
          <p className="flex items-center gap-3 text-sm text-black/50 before:h-px before:flex-1 before:bg-black/15 after:h-px after:flex-1 after:bg-black/15">
            {t('or')}
          </p>
        </>
      )}
      <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
        <label className="flex flex-col gap-1.5 font-semibold">
          {t('email')}
          <input
            className={input}
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="font-semibold text-red-700">
            {error}
          </p>
        )}
        <button className={primary} type="submit" disabled={state === 'busy'}>
          {t('sendLink')}
        </button>
      </form>
      <p className="text-sm text-black/60">{t('note')}</p>
    </div>
  );
}

/** The page the email links to: the token is in the address's #fragment, never sent to a server log. */
export function VerifyLink() {
  const t = useTranslations('account.verify');
  const locale = useLocale();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    history.replaceState(null, '', window.location.pathname);
    if (!token) {
      setFailed(true);
      return;
    }
    verifyLink(token)
      .then(({ user, next }) => {
        setMe(user);
        window.location.replace(next ?? `/${locale}/account`);
      })
      .catch(() => setFailed(true));
  }, [locale]);

  return (
    <div className={card} role="status">
      {failed ? (
        <>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">
            {t('failedTitle')}
          </h1>
          <p className="text-black/75">{t('failedBody')}</p>
          <a className={primary} href={`/${locale}/signin`}>
            {t('again')}
          </a>
        </>
      ) : (
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('working')}</h1>
      )}
    </div>
  );
}
