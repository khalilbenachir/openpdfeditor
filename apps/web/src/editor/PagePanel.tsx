'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { pageOffsets, visibleRange } from '@/viewer/layout';
import { PageView } from '@/viewer/PageView';
import { useEditor } from './context';
import { rotatedSize } from './geometry';
import type { PageEntry, Rotation } from './model';

const THUMB = 112;
const GAP = 64; // room for the page number and actions under each thumbnail

/** Left panel: page thumbnails with reorder, rotate, delete and add blank page. Virtualized. */
export function PagePanel({
  current,
  onSelect,
}: {
  current: number;
  onSelect: (i: number) => void;
}) {
  const t = useTranslations('editPdf.viewer');
  const te = useTranslations('editPdf.editor.pages');
  const format = useFormatter();
  const api = useEditor();
  const { pages } = api.doc;
  const ref = useRef<HTMLElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(800);
  const shown = useMemo(() => pages.map((p) => rotatedSize(p.size, p.rotation)), [pages]);
  const widest = Math.max(...shown.map(([w]) => w));
  const scale = THUMB / widest;
  const { tops, total } = useMemo(() => pageOffsets(shown, scale, GAP), [shown, scale]);
  const [first, last] = visibleRange(tops, shown, scale, scrollTop, height, 2);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setHeight(el.clientHeight);
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = ref.current;
    const top = tops[current];
    if (!el || top === undefined) return;
    const bottom = top + shown[current]![1] * scale + GAP;
    if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight) el.scrollTop = top - 8;
  }, [current, tops, shown, scale]);

  const setPages = (next: PageEntry[]) => api.set({ ...api.doc, pages: next });
  const move = (i: number, d: -1 | 1) => {
    const next = [...pages];
    const [p] = next.splice(i, 1);
    next.splice(i + d, 0, p!);
    setPages(next);
    onSelect(i + d);
  };
  const rotate = (i: number) =>
    setPages(
      pages.map((p, k) =>
        k === i ? { ...p, rotation: ((p.rotation + 90) % 360) as Rotation } : p,
      ),
    );
  const remove = (i: number) => {
    const key = pages[i]!.key;
    api.set({
      ...api.doc,
      pages: pages.filter((_, k) => k !== i),
      items: api.doc.items.filter((it) => it.page !== key),
    });
  };
  const addBlank = () => {
    const size = pages[current]?.size ?? [595.28, 841.89];
    const next = [...pages];
    next.splice(current + 1, 0, {
      key: `b${crypto.randomUUID()}`,
      source: null,
      size: [size[0], size[1]],
      rotation: 0,
    });
    setPages(next);
    onSelect(current + 1);
  };

  const action =
    'inline-flex size-7 items-center justify-center rounded hover:bg-black/10 disabled:opacity-30';

  return (
    <nav
      ref={ref}
      aria-label={t('thumbnails')}
      className="absolute inset-y-0 start-0 z-20 flex w-44 shrink-0 flex-col border-e border-black/10 bg-white shadow-lg sm:static sm:shadow-none"
      data-testid="thumbnails"
    >
      <div className="border-b border-black/10 p-2">
        <button
          type="button"
          onClick={addBlank}
          className="w-full rounded-md px-2 py-1.5 text-sm font-semibold hover:bg-black/5"
        >
          {te('addBlank')}
        </button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <ol className="relative" style={{ height: total }}>
          {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k).map((i) => {
            const p = pages[i]!;
            const n = format.number(i + 1);
            return (
              <li
                key={p.key}
                className="absolute inset-x-0 flex flex-col items-center gap-1"
                style={{ top: tops[i]! - 8 }}
                data-thumb={i + 1}
              >
                <button
                  type="button"
                  onClick={() => onSelect(i)}
                  aria-current={i === current ? 'page' : undefined}
                  aria-label={t('goToPage', { number: i + 1 })}
                  className={`rounded-md p-1 ${i === current ? 'bg-brand-blue/10 ring-2 ring-brand-blue' : 'hover:bg-black/5'}`}
                >
                  <Thumb entry={p} scale={scale} />
                </button>
                <div className="flex items-center gap-0.5 text-xs">
                  <span className="me-1 tabular-nums text-black/70" aria-hidden="true">
                    {n}
                  </span>
                  <button
                    type="button"
                    className={action}
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={te('moveUp', { number: n })}
                    data-tip={te('moveUp', { number: n })}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                      <path d="M3 9l4-4 4 4" stroke="currentColor" strokeWidth="1.6" fill="none" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className={action}
                    onClick={() => move(i, 1)}
                    disabled={i === pages.length - 1}
                    aria-label={te('moveDown', { number: n })}
                    data-tip={te('moveDown', { number: n })}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                      <path d="M3 5l4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className={action}
                    onClick={() => rotate(i)}
                    aria-label={te('rotate', { number: n })}
                    data-tip={te('rotate', { number: n })}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                      <path
                        d="M11 7a4 4 0 1 1-1.2-2.9M11 2v3H8"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        fill="none"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className={action}
                    onClick={() => remove(i)}
                    disabled={pages.length === 1}
                    aria-label={te('delete', { number: n })}
                    data-tip={te('delete', { number: n })}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                      <path
                        d="M3 4h8M5.5 4V2.5h3V4M4 4l.6 8h4.8L10 4"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        fill="none"
                      />
                    </svg>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}

function Thumb({ entry, scale }: { entry: PageEntry; scale: number }) {
  const api = useEditor();
  const [w, h] = entry.size;
  const [rw, rh] = rotatedSize(entry.size, entry.rotation);
  return (
    <div
      className="relative bg-white ring-1 ring-black/10"
      style={{ width: rw * scale, height: rh * scale }}
    >
      <div
        className="absolute"
        style={{
          width: w * scale,
          height: h * scale,
          left: ((rw - w) * scale) / 2,
          top: ((rh - h) * scale) / 2,
          transform: entry.rotation ? `rotate(${entry.rotation}deg)` : undefined,
        }}
      >
        {entry.source !== null && (
          <PageView
            engine={api.engine}
            index={entry.source}
            size={entry.size}
            scale={scale}
            withText={false}
            settleMs={300}
          />
        )}
      </div>
    </div>
  );
}
