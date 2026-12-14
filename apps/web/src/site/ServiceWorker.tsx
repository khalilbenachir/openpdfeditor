'use client';

import { useEffect } from 'react';
import { useLocale } from 'next-intl';
import { TOOL_PAGES } from '@/tools/list';

/**
 * Registers the service worker (production builds only) and asks it to keep this
 * language's home and tool pages, so the browser tools open without a connection.
 */
export function ServiceWorker() {
  const locale = useLocale();
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    // Offline support downloads the tools (about 13 MB); skip it when the visitor saves data.
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;
    let cancelled = false;
    const start = async () => {
      try {
        await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        const reg = await navigator.serviceWorker.ready;
        if (cancelled) return;
        reg.active?.postMessage({
          type: 'cache-pages',
          urls: [`/${locale}`, ...TOOL_PAGES.map((t) => `/${locale}/${t.slug}`)],
        });
      } catch {
        /* no offline support in this browser */
      }
    };
    // After the page has loaded, so it never competes with the first paint.
    if (document.readyState === 'complete') void start();
    else window.addEventListener('load', () => void start(), { once: true });
    return () => {
      cancelled = true;
    };
  }, [locale]);
  return null;
}
