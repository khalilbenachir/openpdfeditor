'use client';

import { useEffect, useMemo, useState } from 'react';
import type { PdfEngine } from './engine';
import type { ViewLine } from './protocol';

const cache = new WeakMap<PdfEngine, Map<number, Promise<ViewLine[]>>>();

function linesFor(engine: PdfEngine, index: number) {
  let pages = cache.get(engine);
  if (!pages) cache.set(engine, (pages = new Map()));
  let p = pages.get(index);
  if (!p) pages.set(index, (p = engine.text(index)));
  return p;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
function measure(text: string, fontPx: number) {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return 0;
  measureCtx.font = `${fontPx}px sans-serif`;
  return measureCtx.measureText(text).width;
}

/**
 * Invisible text over the page image, so people can select and copy text and
 * screen readers can read it. Each line is stretched to the width of the
 * original line so a selection covers the right words.
 */
export function TextLayer({
  engine,
  index,
  scale,
}: {
  engine: PdfEngine;
  index: number;
  scale: number;
}) {
  const [lines, setLines] = useState<ViewLine[] | null>(null);

  useEffect(() => {
    let live = true;
    linesFor(engine, index)
      .then((l) => live && setLines(l))
      .catch(() => live && setLines([]));
    return () => {
      live = false;
    };
  }, [engine, index]);

  // Width ratios do not depend on scale: measure once at 100 px.
  const ratios = useMemo(
    () =>
      lines?.map((l) => {
        const h = l.bbox[3] - l.bbox[1];
        const natural = measure(l.text, 100) * (h / 100);
        return natural > 0 ? (l.bbox[2] - l.bbox[0]) / natural : 1;
      }) ?? [],
    [lines],
  );

  if (!lines) return null;
  return (
    <div className="pdf-text-layer absolute inset-0 overflow-hidden leading-none" data-text-layer>
      {lines.map((l, i) => {
        const h = (l.bbox[3] - l.bbox[1]) * scale;
        return (
          <span
            key={i}
            dir={l.rtl ? 'rtl' : 'ltr'}
            className="absolute whitespace-pre text-transparent"
            style={{
              left: l.bbox[0] * scale,
              top: l.bbox[1] * scale,
              fontSize: h,
              fontFamily: 'sans-serif',
              transform: `scaleX(${ratios[i]})`,
              transformOrigin: '0 0',
            }}
          >
            {l.text}
          </span>
        );
      })}
    </div>
  );
}
