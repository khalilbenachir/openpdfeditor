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
