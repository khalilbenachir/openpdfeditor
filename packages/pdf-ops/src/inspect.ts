/**
 * inspectPdf(): read a PDF back into plain data, for tests and E2E checks.
 * "Did the edit land?" is answered by comparing these numbers and strings,
 * never by trusting the editor's own state.
 */
import * as mupdf from 'mupdf';
import type { Rect } from './schema';

export type TextLine = { text: string; bbox: Rect; fonts: string[]; size: number };
export type PageInspection = {
  width: number;
  height: number;
  rotation: number;
  text: string;
  lines: TextLine[];
  images: number;
  annotations: { type: string; rect: Rect }[];
};
export type PdfInspection = {
  pageCount: number;
  encrypted: boolean;
  metadata: Record<string, string>;
  pages: PageInspection[];
};

export function inspectPdf(
  pdf: Uint8Array,
  options: { password?: string; maxPages?: number } = {},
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
    }));
    const rotate = pdfPage?.getObject().getInheritable('Rotate');
    pages.push({
      width: x1 - x0,
      height: y1 - y0,
      rotation: rotate && !rotate.isNull() ? rotate.asNumber() : 0,
      text: lines.map((l) => l.text).join('\n'),
      lines,
      images,
      annotations,
    });
  }
  return { pageCount, encrypted, metadata, pages };
}
