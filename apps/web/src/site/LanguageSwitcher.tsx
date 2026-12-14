'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { localeNames, locales } from '@/i18n/routing';

/** Same page in another language: swap the first path segment. */
function switchPath(pathname: string, locale: string): string {
  const parts = pathname.split('/');
  parts[1] = locale;
  return parts.join('/') || `/${locale}`;
}

/**
 * A disclosure with one link per language. Following a link sets the NEXT_LOCALE
 * cookie (in the middleware), so the next visit to "/" opens in that language.
 */
export function LanguageSwitcher({ up = false }: { up?: boolean }) {
  const t = useTranslations('site');
  const locale = useLocale();
  const pathname = usePathname() ?? `/${locale}`;
  const ref = useRef<HTMLDetailsElement>(null);

  // Close when the pointer or focus goes elsewhere, or on Escape.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const away = (e: Event) => {
      if (el.open && !el.contains(e.target as Node)) el.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && el.open) {
        el.open = false;
        el.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    el.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
      el.removeEventListener('keydown', esc);
    };
  }, []);

  return (
    <details ref={ref} className="relative" data-testid="language-switcher">
      <summary
        className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-[15px] font-semibold hover:bg-black/5"
        aria-label={t('language', { name: localeNames[locale as keyof typeof localeNames] })}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="flex-none">
          <path
            d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
        <span>{localeNames[locale as keyof typeof localeNames]}</span>
      </summary>
      <ul
        className={`absolute end-0 z-30 flex min-w-44 flex-col rounded-lg bg-white p-1 shadow-lg ring-1 ring-black/10 ${
          up ? 'bottom-full mb-2' : 'top-full mt-1'
        }`}
      >
        {locales.map((l) => (
          <li key={l}>
            <a
              href={switchPath(pathname, l)}
              hrefLang={l}
              lang={l}
              aria-current={l === locale ? 'true' : undefined}
              className={`flex min-h-11 items-center rounded-md px-3 text-[15px] hover:bg-brand-blue-soft ${
                l === locale ? 'font-bold text-brand-blue-dark' : ''
              }`}
            >
              {localeNames[l]}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
