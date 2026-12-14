'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { AccountError, getEntitlements, saveFile, useMe } from './api';

/**
 * "Save to my files": shown to signed-in people whose plan has space. `get`
 * gives the bytes when pressed (the editor makes its file only then).
 */
export function SaveToFiles({
  get,
  className = '',
}: {
  get: () => Promise<{ name: string; bytes: Uint8Array; type: string }>;
  className?: string;
}) {
  const t = useTranslations('account.files');
  const locale = useLocale();
  const me = useMe();
  const [space, setSpace] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'full' | 'failed'>('idle');

  useEffect(() => {
    if (!me?.user) return;
    void getEntitlements()
      .then((e) => setSpace(e.limits.storageMb > 0))
      .catch(() => setSpace(false));
  }, [me?.user]);

  if (!me?.user || !space) return null;

  const save = async () => {
    setState('busy');
    try {
      const f = await get();
      await saveFile(f.name, f.bytes, f.type);
      setState('done');
    } catch (e) {
      console.error(e);
      setState(e instanceof AccountError && e.code === 'storage-full' ? 'full' : 'failed');
    }
  };

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
      <button
        type="button"
        className="min-h-11 rounded-md px-4 font-semibold text-brand-blue-dark ring-1 ring-brand-blue/40 hover:bg-brand-blue-soft disabled:opacity-60"
        disabled={state === 'busy' || state === 'done'}
        onClick={() => void save()}
        data-testid="save-to-files"
      >
        {state === 'busy' ? t('saving') : state === 'done' ? t('saved') : t('save')}
      </button>
      {state === 'done' && (
        <a className="text-sm font-semibold underline" href={`/${locale}/account#files`}>
          {t('open')}
        </a>
      )}
      {(state === 'full' || state === 'failed') && (
        <span role="alert" className="text-sm font-semibold text-red-700">
          {t(state === 'full' ? 'full' : 'failed')}
        </span>
      )}
    </span>
  );
}
