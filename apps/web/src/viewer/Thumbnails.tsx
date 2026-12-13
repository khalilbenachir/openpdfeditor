'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { PdfEngine } from './engine';
import { pageOffsets, visibleRange } from './layout';
import { PageView } from './PageView';

const THUMB_WIDTH = 120;
const GAP = 28; // room for the page number under each thumbnail

/** Side panel of small pages. Virtualized like the main list. */
export function Thumbnails({
  engine,
  sizes,
  current,
  onSelect,
}: {
  engine: PdfEngine;
  sizes: [number, number][];
  current: number;
  onSelect: (page: number) => void;
}) {
  const t = useTranslations('editPdf.viewer');
  const format = useFormatter();
  const ref = useRef<HTMLElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(800);
  const widest = Math.max(...sizes.map(([w]) => w));
  const scale = THUMB_WIDTH / widest;
  const { tops, total } = useMemo(() => pageOffsets(sizes, scale, GAP), [sizes, scale]);
  const [first, last] = visibleRange(tops, sizes, scale, scrollTop, height, 2);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setHeight(el.clientHeight);
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep the current page's thumbnail in view.
  useEffect(() => {
    const el = ref.current;
    const top = tops[current];
    if (!el || top === undefined) return;
    const bottom = top + sizes[current]![1] * scale;
    if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight) el.scrollTop = top - GAP;
  }, [current, tops, sizes, scale]);

  return (
    <nav
      ref={ref}
      aria-label={t('thumbnails')}
      className="absolute inset-y-0 start-0 z-10 w-44 shrink-0 overflow-y-auto border-e border-black/10 bg-white shadow-lg sm:static sm:shadow-none"
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      data-testid="thumbnails"
    >
      <ol className="relative" style={{ height: total }}>
        {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k).map((i) => (
          <li
            key={i}
            className="absolute inset-x-0 flex justify-center"
            style={{ top: tops[i]! - 8 }}
          >
            <button
              type="button"
              onClick={() => onSelect(i)}
              aria-current={i === current ? 'page' : undefined}
              aria-label={t('goToPage', { number: i + 1 })}
              className={`flex flex-col items-center gap-1 rounded-md p-1 ${
                i === current ? 'bg-brand-blue/10 ring-2 ring-brand-blue' : 'hover:bg-black/5'
              }`}
            >
              <PageView
                engine={engine}
                index={i}
                size={sizes[i]!}
                scale={scale}
                withText={false}
                settleMs={300}
              />
              <span className="text-xs tabular-nums text-black/70" aria-hidden="true">
                {format.number(i + 1)}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
