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

/** Colours (0–255 RGB) of the rendered page at points given in page space (top-left origin). For tests. */
export function pixelsAt(
  pdf: Uint8Array,
  pageIndex: number,
  points: [number, number][],
): [number, number, number][] {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  const page = doc.loadPage(pageIndex);
  const pixmap = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
  const [x0 = 0, y0 = 0] = pixmap.getBounds();
  const w = pixmap.getWidth();
  const n = pixmap.getNumberOfComponents();
  const data = pixmap.getPixels();
  return points.map(([x, y]) => {
    const i = (Math.floor(y - y0) * w + Math.floor(x - x0)) * n;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  });
}
