'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PageImage } from '@ope/pdf-ops/view';
import type { PdfEngine } from '@/viewer/engine';
import { useEditor } from './context';
import { newId, type Item, type PageEntry, type PdfImageItem } from './model';

/** Images of each page, read once per open file. */
const cache = new WeakMap<PdfEngine, Map<number, Promise<PageImage[]>>>();
export function pageImageList(engine: PdfEngine, page: number): Promise<PageImage[]> {
  let m = cache.get(engine);
  if (!m) cache.set(engine, (m = new Map()));
  let p = m.get(page);
  if (!p) {
    p = engine.images(page);
    m.set(page, p);
    p.catch(() => m!.delete(page));
  }
  return p;
}

export function toPdfImageItem(img: PageImage, page: string, preview: string): PdfImageItem {
  const x = img.centre[0] - img.width / 2;
  const y = img.centre[1] - img.height / 2;
  return {
    id: newId(),
    page,
    kind: 'pdfImage',
    x,
    y,
    w: img.width,
    h: img.height,
    rotate: img.rotate,
    deleted: false,
    preview,
    replace: null,
    original: {
      index: img.index,
      bbox: img.bbox,
      x,
      y,
      w: img.width,
      h: img.height,
      rotate: img.rotate,
      flipped: img.flipped,
      clip: img.clip,
    },
  };
}

/**
 * The clip of an image from the file as a CSS polygon in the image element's own
 * frame (before its rotation), so the crop moves, turns and stretches with it.
 */
export function clipPolygon(o: PdfImageItem['original'], mirrored: boolean): string | undefined {
  if (!o.clip) return undefined;
  const [x0, y0, x1, y1] = o.clip;
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  const a = (-o.rotate * Math.PI) / 180;
  const pts = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([px, py]) => {
    const dx = px! - cx;
    const dy = py! - cy;
    const u = (dx * Math.cos(a) - dy * Math.sin(a)) / o.w + 0.5;
    let v = (dx * Math.sin(a) + dy * Math.cos(a)) / o.h + 0.5;
    // A mirrored element is turned upside down after the clip applies.
    if (mirrored) v = 1 - v;
    return `${(u * 100).toFixed(2)}% ${(v * 100).toFixed(2)}%`;
  });
  return `polygon(${pts.join(', ')})`;
}

/** With the Edit tool: an outline over every image of the page. Click one to select it. */
export function ImageLayer({ entry, items }: { entry: PageEntry; items: Item[] }) {
  const t = useTranslations('editPdf.editor');
  const api = useEditor();
  const { scale } = api;
  const [images, setImages] = useState<PageImage[] | null>(null);

  useEffect(() => {
    if (entry.source === null) return;
    let live = true;
    pageImageList(api.engine, entry.source)
      .then((r) => live && setImages(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api.engine, entry.source]);

  if (!images?.length || entry.source === null) return null;
  const taken = new Set(items.flatMap((i) => (i.kind === 'pdfImage' ? [i.original.index] : [])));

  const pick = async (img: PageImage) => {
    const png = await api.engine.imagePng(entry.source!, img.index).catch(() => null);
    if (!png) return api.notify(t('errors.imageEdit'), 'error');
    const asset = `pdfimg:${entry.key}:${img.index}`;
    const item = toPdfImageItem(img, entry.key, asset);
    const doc = api.doc;
    api.set({
      ...doc,
      assets: { ...doc.assets, [asset]: { bytes: png, mime: 'image/png' } },
      items: [...doc.items, item],
    });
    api.select([item.id]);
    api.setTool('select');
    // Keyboard focus on the new item once it is drawn, so arrow keys and Delete work next.
    setTimeout(
      () => document.querySelector<HTMLElement>(`[data-item-id="${item.id}"]`)?.focus(),
      50,
    );
  };

  return (
    <div className="pointer-events-none absolute inset-0" data-testid={`images-${entry.key}`}>
      {images
        .filter((img) => !taken.has(img.index))
        .map((img) => {
          // The visible part: the image's box cut by its clip.
          const c = img.clip;
          const [x0, y0, x1, y1] = c
            ? [
                Math.max(img.bbox[0], c[0]),
                Math.max(img.bbox[1], c[1]),
                Math.min(img.bbox[2], c[2]),
                Math.min(img.bbox[3], c[3]),
              ]
            : img.bbox;
          if (x1 - x0 < 2 || y1 - y0 < 2) return null;
          return (
            <button
              key={img.index}
              type="button"
              aria-label={t('existing.editImage', { number: img.index + 1 })}
              data-image={img.index}
              className="pointer-events-auto absolute cursor-pointer rounded-sm outline-1 outline-brand-orange/50 hover:bg-brand-orange/10 hover:outline-2 hover:outline-brand-orange focus-visible:outline-2 focus-visible:outline-brand-blue"
              style={{
                left: x0 * scale - 1,
                top: y0 * scale - 1,
                width: (x1 - x0) * scale + 2,
                height: (y1 - y0) * scale + 2,
                outlineStyle: 'dashed',
              }}
              onClick={() => void pick(img)}
            />
          );
        })}
    </div>
  );
}
