import * as mupdf from 'mupdf';

/** Render one page to PNG bytes at `dpi` (default 72 = 1 pixel per point). Annotations included. */
export function renderPage(pdf: Uint8Array, pageIndex: number, dpi = 72): Uint8Array {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  const page = doc.loadPage(pageIndex);
  const scale = dpi / 72;
  const pixmap = page.toPixmap(
    mupdf.Matrix.scale(scale, scale),
    mupdf.ColorSpace.DeviceRGB,
    false,
    true,
  );
  return pixmap.asPNG().slice();
}
