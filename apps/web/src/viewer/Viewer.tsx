'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { PdfEngine } from './engine';
import {
  PAGE_GAP,
  clamp,
  currentPage,
  pageOffsets,
  scaleFor,
  visibleRange,
  zoomIn,
  zoomOut,
  type Zoom,
} from './layout';
import { PageView } from './PageView';
import { Thumbnails } from './Thumbnails';

type Props = {
  engine: PdfEngine;
  fileName: string;
  sizes: [number, number][];
  onClose: () => void;
};

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function Viewer({ engine, fileName, sizes, onClose }: Props) {
  const t = useTranslations('editPdf.viewer');
  const format = useFormatter();
  const [scrollRef, viewport] = useElementSize<HTMLDivElement>();
  const [zoom, setZoom] = useState<Zoom>({ mode: 'fit-width' });
  const [scrollTop, setScrollTop] = useState(0);
  const [showThumbs, setShowThumbs] = useState(true);
  const [pageInput, setPageInput] = useState('1');

  const scale = viewport.width ? scaleFor(zoom, sizes, viewport.width, viewport.height) : 0;
  const { tops, total } = useMemo(() => pageOffsets(sizes, scale || 1), [sizes, scale]);
  const widest = Math.max(...sizes.map(([w]) => w));
  const [first, last] = scale
    ? visibleRange(tops, sizes, scale, scrollTop, viewport.height, 1)
    : [0, -1];
  const current = currentPage(tops, scrollTop, viewport.height);

  // Hide thumbnails by default on small screens.
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setShowThumbs(false);
  }, []);

  useEffect(() => setPageInput(String(current + 1)), [current]);

  // Keep the same spot in view when the zoom changes.
  const anchor = useRef<{ page: number; offset: number } | null>(null);
  const prevScale = useRef(scale);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !scale || prevScale.current === scale) return;
    const a = anchor.current;
    if (a && prevScale.current) {
      el.scrollTop = tops[a.page]! + a.offset * (scale / prevScale.current);
      setScrollTop(el.scrollTop);
    }
    prevScale.current = scale;
  }, [scale, tops, scrollRef]);

  const changeZoom = useCallback(
    (next: Zoom) => {
      const page = currentPage(tops, scrollTop, viewport.height);
      anchor.current = { page, offset: scrollTop - tops[page]! };
      setZoom(next);
    },
    [tops, scrollTop, viewport.height],
  );

  const goTo = useCallback(
    (page: number) => {
      const el = scrollRef.current;
      const p = Math.min(sizes.length - 1, Math.max(0, page));
      if (el) el.scrollTop = tops[p]! - PAGE_GAP;
    },
    [scrollRef, sizes.length, tops],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === '=' || e.key === '+'))
      changeZoom({ mode: 'custom', value: zoomIn(scale) });
    else if (mod && e.key === '-') changeZoom({ mode: 'custom', value: zoomOut(scale) });
    else if (mod && e.key === '0') changeZoom({ mode: 'fit-width' });
    else if (e.key === 'PageDown' || (e.key === 'ArrowDown' && e.altKey)) goTo(current + 1);
    else if (e.key === 'PageUp' || (e.key === 'ArrowUp' && e.altKey)) goTo(current - 1);
    else if (e.key === 'Home' && mod) goTo(0);
    else if (e.key === 'End' && mod) goTo(sizes.length - 1);
    else return;
    e.preventDefault();
  };

  const zoomValue = zoom.mode === 'custom' ? String(zoom.value) : zoom.mode;
  const percent = format.number(scale || 1, { style: 'percent', maximumFractionDigits: 0 });

  const buttonClass =
    'inline-flex min-h-10 min-w-10 items-center justify-center rounded-md text-brand-ink hover:bg-black/5 disabled:opacity-40';

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-black/10 bg-white px-3 py-2">
        <button
          type="button"
          className={buttonClass}
          onClick={() => setShowThumbs((s) => !s)}
          aria-pressed={showThumbs}
          aria-label={t('toggleThumbnails')}
          data-tip={t('toggleThumbnails')}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M3 4h4v4H3zM3 12h4v4H3zM10 5h7M10 13h7"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
            />
          </svg>
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold" title={fileName}>
          {fileName}
        </p>

        <nav className="flex items-center gap-1" aria-label={t('pageNavigation')}>
          <button
            type="button"
            className={buttonClass}
            onClick={() => goTo(current - 1)}
            disabled={current === 0}
            aria-label={t('previousPage')}
            data-tip={t('previousPage')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 12l5-5 5 5" stroke="currentColor" strokeWidth="1.8" fill="none" />
            </svg>
          </button>
          <form
            className="flex items-center gap-1 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number.parseInt(pageInput, 10);
              if (Number.isFinite(n)) goTo(n - 1);
            }}
          >
            <label htmlFor="page-number" className="sr-only">
              {t('pageNumber')}
            </label>
            <input
              id="page-number"
              inputMode="numeric"
              className="w-12 rounded-md border border-black/20 px-1 py-1 text-center tabular-nums"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setPageInput(String(current + 1))}
            />
            <span className="whitespace-nowrap tabular-nums" data-testid="page-count">
              {t('ofPages', { count: sizes.length })}
            </span>
          </form>
          <button
            type="button"
            className={buttonClass}
            onClick={() => goTo(current + 1)}
            disabled={current === sizes.length - 1}
            aria-label={t('nextPage')}
            data-tip={t('nextPage')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.8" fill="none" />
            </svg>
          </button>
        </nav>

        <div className="flex items-center gap-1" role="group" aria-label={t('zoom')}>
          <button
            type="button"
            className={buttonClass}
            onClick={() => changeZoom({ mode: 'custom', value: zoomOut(scale) })}
            aria-label={t('zoomOut')}
            data-tip={t('zoomOut')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 10h10" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
          <label htmlFor="zoom-select" className="sr-only">
            {t('zoom')}
          </label>
          <select
            id="zoom-select"
            className="rounded-md border border-black/20 bg-white px-1 py-1 text-sm"
            value={zoomValue}
            onChange={(e) => {
              const v = e.target.value;
              changeZoom(
                v === 'fit-width' || v === 'fit-page'
                  ? { mode: v }
                  : { mode: 'custom', value: clamp(Number(v)) },
              );
            }}
          >
            <option value="fit-width">{t('fitWidth')}</option>
            <option value="fit-page">{t('fitPage')}</option>
            {zoom.mode === 'custom' && ![0.5, 0.75, 1, 1.25, 1.5, 2, 3].includes(zoom.value) && (
              <option value={String(zoom.value)}>{percent}</option>
            )}
            {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((v) => (
              <option key={v} value={String(v)}>
                {format.number(v, { style: 'percent' })}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={buttonClass}
            onClick={() => changeZoom({ mode: 'custom', value: zoomIn(scale) })}
            aria-label={t('zoomIn')}
            data-tip={t('zoomIn')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 10h10M10 5v10" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
        </div>

        <button
          type="button"
          className={`${buttonClass} px-3 text-sm font-semibold`}
          onClick={onClose}
        >
          {t('openAnother')}
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {showThumbs && (
          <Thumbnails engine={engine} sizes={sizes} current={current} onSelect={goTo} />
        )}
        <div
          ref={scrollRef}
          className="relative min-w-0 flex-1 overflow-auto bg-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
          tabIndex={0}
          role="region"
          aria-label={t('document')}
          onKeyDown={onKeyDown}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          data-testid="page-list"
          data-scale={scale}
        >
          {scale > 0 && (
            <div
              className="relative"
              style={{
                height: total,
                width: Math.max(widest * scale + 2 * PAGE_GAP, viewport.width),
              }}
            >
              {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k).map(
                (i) => (
                  <div
                    key={i}
                    className="absolute inset-x-0 flex justify-center"
                    style={{ top: tops[i] }}
                  >
                    <PageView engine={engine} index={i} size={sizes[i]!} scale={scale} />
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
