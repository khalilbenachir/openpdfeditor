import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as mupdf from 'mupdf';
import { apply, inspectPdf, type OpInput, type Quad } from '../src';
import { nodeFontLoader } from '../src/node';

export const CORPUS = fileURLToPath(new URL('../../../corpus/', import.meta.url));

export function corpusFile(name: string): Uint8Array {
  return new Uint8Array(readFileSync(CORPUS + name));
}

/** A one-page A4 PDF with Helvetica text lines, made with MuPDF (no fonts embedded). */
export function makePdf(
  lines: string[] = ['Hello world', 'Second line of text'],
  pages = 1,
): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font('Helvetica'));
  for (let p = 0; p < pages; p++) {
    const res = doc.addObject({ Font: { F1: font } });
    const body = lines.map((l, i) => `BT /F1 12 Tf 72 ${770 - i * 20} Td (${l}) Tj ET`).join('\n');
    doc.insertPage(
      -1,
      doc.addPage([0, 0, 595, 842], 0, res, `${body}\nBT /F1 10 Tf 72 40 Td (Page ${p + 1}) Tj ET`),
    );
  }
  return doc.saveToBuffer('compress').asUint8Array().slice();
}

/** Quads of every character of `needle` on a page (first match), in page space. */
export function findQuads(pdf: Uint8Array, page: number, needle: string): Quad[] {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  const hits = doc.loadPage(page).search(needle, {});
  if (!hits[0]) throw new Error(`"${needle}" not found on page ${page}`);
  return hits[0] as unknown as Quad[];
}

export async function run(pdf: Uint8Array, ops: OpInput[], assets?: Record<string, Uint8Array>) {
  const result = await apply(pdf, ops, { loadFont: nodeFontLoader, assets });
  return { ...result, info: inspectPdf(result.pdf) };
}

/** A 4×4 PNG of one colour (0-255 RGB), made by MuPDF. */
export function solidPng([r, g, b]: [number, number, number], w = 4, h = 4): Uint8Array {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let i = 0; i < px.length; i += 3) {
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  }
  return pix.asPNG().slice();
}

/**
 * A one-page A4 PDF (595 × 842) with four images, made by hand:
 * 0. red XObject at page box [100, 100, 200, 200] with a black bar drawn over its lower half,
 * 1. blue inline image at [300, 100, 350, 150],
 * 2. green XObject at [100, 300, 300, 400], clipped to [100, 300, 200, 400],
 * 3. yellow XObject drawn upside down at [300, 300, 400, 350].
 */
export function makeImagePdf(): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const img = (rgb: [number, number, number]) => doc.addImage(new mupdf.Image(solidPng(rgb)));
  const font = doc.addSimpleFont(new mupdf.Font('Helvetica'));
  const res = doc.addObject({
    Font: { F1: font },
    XObject: { Red: img([255, 0, 0]), Green: img([0, 160, 0]), Yellow: img([255, 220, 0]) },
  });
  // Page space y = 842 - user space y.
  const content = [
    'q 100 0 0 100 100 642 cm /Red Do Q',
    '0 0 0 rg 90 642 120 30 re f',
    'q 50 0 0 50 300 692 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /F /AHx ID 0000FF0000FF0000FF0000FF> EI Q',
    'q 100 442 100 100 re W n q 200 0 0 100 100 442 cm /Green Do Q Q',
    'q 100 0 0 -50 300 542 cm /Yellow Do Q',
    'BT /F1 12 Tf 72 40 Td (Images page) Tj ET',
  ].join('\n');
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, content));
  return doc.saveToBuffer('compress').asUint8Array().slice();
}
