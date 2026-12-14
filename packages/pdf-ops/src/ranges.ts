/** Page ranges as people type them. No MuPDF here, so the UI can check input on the main thread. */
import { PdfOpsError } from './errors';

/** A page range, 0-based and inclusive. */
export type PageRange = [number, number];

/**
 * Read page ranges as people type them: "1-3, 5, 8-". Pages are 1-based in the
 * text and 0-based in the result. Throws PdfOpsError on anything else.
 */
export function parsePageRanges(text: string, pageCount: number): PageRange[] {
  const parts = text
    .split(/[,;\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new PdfOpsError('No pages given');
  return parts.map((part) => {
    const m = /^(\d*)\s*[-–]\s*(\d*)$/.exec(part) ?? /^(\d+)()$/.exec(part);
    if (!m || (m[1] === '' && m[2] === '')) throw new PdfOpsError(`Not a page range: ${part}`);
    const single = !part.includes('-') && !part.includes('–');
    const from = m[1] === '' ? 1 : Number(m[1]);
    const to = single ? from : m[2] === '' ? pageCount : Number(m[2]);
    if (from < 1 || to < from || to > pageCount)
      throw new PdfOpsError(`Pages ${part} are outside 1-${pageCount}`);
    return [from - 1, to - 1];
  });
}
