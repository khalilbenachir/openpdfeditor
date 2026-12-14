/**
 * inspectPdf(): read a PDF back into plain data, for tests and E2E checks.
 * "Did the edit land?" is answered by comparing these numbers and strings,
 * never by trusting the editor's own state.
 */
import * as mupdf from 'mupdf';
import { pageImages } from './images';
import type { Rect } from './schema';

export type TextLine = { text: string; bbox: Rect; fonts: string[]; size: number };
export type PageInspection = {
  width: number;
  height: number;
  rotation: number;
  text: string;
  lines: TextLine[];
  images: number;
  /** Boxes of the images the page content draws (pageImages() order). Only with `imageBoxes: true`. */
  imageBoxes: Rect[];
  annotations: { type: string; rect: Rect; contents: string }[];
};

export type FieldInspection = {
  name: string;
  /** MuPDF field type: text, checkbox, radiobutton, combobox, listbox, button, signature. */
  type: string;
  value: string;
  page: number;
};
export type PdfInspection = {
  pageCount: number;
  encrypted: boolean;
  metadata: Record<string, string>;
  pages: PageInspection[];
  /** Form fields (one entry per widget) of the inspected pages. */
  fields: FieldInspection[];
};

export function inspectPdf(
  pdf: Uint8Array,
  options: { password?: string; maxPages?: number; imageBoxes?: boolean } = {},
): PdfInspection {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  const encrypted = doc.needsPassword();
  if (encrypted && options.password) doc.authenticatePassword(options.password);
  const metadata: Record<string, string> = {};
  for (const key of ['format', 'info:Title', 'info:Author', 'info:Producer', 'info:Creator']) {
    const v = doc.getMetaData(key);
    if (v) metadata[key.replace('info:', '').toLowerCase()] = v;
  }
  const pageCount = doc.countPages();
  const pages: PageInspection[] = [];
  const fields: FieldInspection[] = [];
  for (let i = 0; i < Math.min(pageCount, options.maxPages ?? Infinity); i++) {
    const page = doc.loadPage(i);
    const [x0, y0, x1, y1] = page.getBounds();
    const lines: TextLine[] = [];
    let images = 0;
    let line: TextLine | null = null;
    page.toStructuredText('preserve-whitespace,preserve-images').walk({
      onImageBlock() {
        images++;
      },
      beginLine(bbox) {
        line = { text: '', bbox: bbox as Rect, fonts: [], size: 0 };
      },
      onChar(c, _origin, font, size) {
        if (!line) return;
        line.text += c;
        const name = font.getName().replace(/^[A-Z]{6}\+/, '');
        if (!line.fonts.includes(name)) line.fonts.push(name);
        line.size = Math.max(line.size, size);
      },
      endLine() {
        if (line && line.text.trim()) lines.push(line);
        line = null;
      },
    });
    const pdfPage = page instanceof mupdf.PDFPage ? page : null;
    const annotations = (pdfPage?.getAnnotations() ?? []).map((a) => ({
      type: a.getType(),
      rect: a.getBounds() as Rect,
      contents: a.getContents(),
    }));
    for (const w of pdfPage?.getWidgets() ?? []) {
      fields.push({ name: w.getName(), type: w.getFieldType(), value: w.getValue(), page: i });
    }
    const rotate = pdfPage?.getObject().getInheritable('Rotate');
    pages.push({
      width: x1 - x0,
      height: y1 - y0,
      rotation: rotate && !rotate.isNull() ? rotate.asNumber() : 0,
      text: lines.map((l) => l.text).join('\n'),
      lines,
      images,
      imageBoxes: pdfPage && options.imageBoxes ? pageImages(pdfPage).map((m) => m.bbox) : [],
      annotations,
    });
  }
  return { pageCount, encrypted, metadata, pages, fields };
}
