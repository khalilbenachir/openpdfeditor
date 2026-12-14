'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Cancelled, type PdfEngine } from './engine';
import { TextLayer } from './TextLayer';

type Props = {
  engine: PdfEngine;
  index: number;
  size: [number, number];
  scale: number;
  /** Show the selectable text layer (off for thumbnails). */
  withText?: boolean;
  /** Wait this long after the last scale change before re-rendering sharper. */
  settleMs?: number;
  /** Images of the page (pageImages() indexes) the editor draws itself, left out of the render. */
  hideImages?: number[];
};

/**
 * One page: a canvas painted by the worker at screen sharpness, plus a hidden
 * text layer. While zooming, the old bitmap is stretched until the new one is ready.
 */
function PageViewImpl({
  engine,
  index,
  size,
  scale,
  withText = true,
  settleMs = 120,
  hideImages,
}: Props) {
  const t = useTranslations('editPdf.viewer');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);
  const width = size[0] * scale;
  const height = size[1] * scale;
  const hidden = hideImages?.length ? hideImages.join(',') : '';

  useEffect(() => {
    const controller = new AbortController();
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    const timer = setTimeout(
      () => {
        engine
          .render(
            index,
            scale * dpr,
            controller.signal,
            hidden ? hidden.split(',').map(Number) : undefined,
          )
          .then((image) => {
            const canvas = canvasRef.current;
            if (!canvas || controller.signal.aborted) return;
            canvas.width = image.width;
            canvas.height = image.height;
            canvas.getContext('2d')?.putImageData(image, 0, 0);
            setRendered(true);
          })
          .catch((e: unknown) => {
            if (!(e instanceof Cancelled)) console.error(e);
          });
      },
      rendered ? settleMs : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `rendered` only decides the first delay; re-rendering when it flips would loop.
  }, [engine, index, scale, settleMs, hidden]);

  return (
    <div
      className="relative bg-white shadow-sm ring-1 ring-black/10"
      style={{ width, height }}
      role="img"
      aria-label={t('pageLabel', { number: index + 1 })}
      data-page={index + 1}
      data-rendered={rendered}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      {withText && <TextLayer engine={engine} index={index} scale={scale} />}
    </div>
  );
}

export const PageView = memo(PageViewImpl);
