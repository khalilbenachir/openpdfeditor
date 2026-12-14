/**
 * Read-only helpers for the viewer: open a file, list page sizes, render a
 * page to RGBA pixels, and get text lines for the selectable text layer.
 * Runs in the browser's Web Worker; nothing here changes the PDF.
 */
import * as mupdf from 'mupdf';
import { embeddedFontFile, needsFallback, pageText, type FontFile, type PageText } from './blocks';

export type { FontFile, PageText, TextBlock } from './blocks';
import type { Quad, Rect } from './schema';

export type OpenResult =
  | { status: 'ok'; pageCount: number; sizes: [number, number][]; title?: string }
  | { status: 'needs-password' }
  | { status: 'wrong-password' }
  | { status: 'not-pdf' };

export type ViewLine = { text: string; bbox: Rect; rtl: boolean };

/** Largest bitmap we render (width × height), to stay well inside mobile memory limits. */
export const MAX_PIXELS = 16_000_000;

export class ViewDocument {
  private pages = new Map<number, mupdf.Page>();

  private constructor(private doc: mupdf.Document) {}

  static open(bytes: Uint8Array, password?: string): { result: OpenResult; doc?: ViewDocument } {
    let doc: mupdf.Document;
    try {
      doc = mupdf.Document.openDocument(bytes, 'application/pdf');
    } catch {
      return { result: { status: 'not-pdf' } };
    }
    if (doc.needsPassword()) {
      if (!password) return { result: { status: 'needs-password' } };
      if (!doc.authenticatePassword(password)) return { result: { status: 'wrong-password' } };
    }
    const view = new ViewDocument(doc);
    const pageCount = doc.countPages();
    if (pageCount === 0) return { result: { status: 'not-pdf' } };
    const sizes: [number, number][] = [];
    for (let i = 0; i < pageCount; i++) {
      const [x0, y0, x1, y1] = view.page(i).getBounds();
      sizes.push([x1 - x0, y1 - y0]);
    }
    // Keep only a few pages loaded; sizes are all the list needs.
    view.pages.clear();
    const title = doc.getMetaData('info:Title') || undefined;
    return { result: { status: 'ok', pageCount, sizes, title }, doc: view };
  }

  private page(index: number): mupdf.Page {
    let p = this.pages.get(index);
    if (!p) {
      p = this.doc.loadPage(index);
      this.pages.set(index, p);
      // Small LRU: forget the oldest page when more than 8 are loaded.
      if (this.pages.size > 8) {
        const oldest = this.pages.keys().next().value!;
        this.pages.get(oldest)?.destroy();
        this.pages.delete(oldest);
      }
    }
    return p;
  }

  /** Render at `scale` pixels per point. Returns RGBA pixels copied out of WASM memory. */
  render(
    index: number,
    scale: number,
  ): { width: number; height: number; pixels: Uint8ClampedArray } {
    const page = this.page(index);
    const [x0, y0, x1, y1] = page.getBounds();
    const area = (x1 - x0) * (y1 - y0) * scale * scale;
    const s = area > MAX_PIXELS ? scale * Math.sqrt(MAX_PIXELS / area) : scale;
    const pixmap = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, true, true);
    const width = pixmap.getWidth();
    const height = pixmap.getHeight();
    const pixels = new Uint8ClampedArray(pixmap.getPixels());
    pixmap.destroy();
    return { width, height, pixels };
  }

  /** Text lines in page space, for the hidden text layer. */
  text(index: number): ViewLine[] {
    const lines: ViewLine[] = [];
    const stext = this.page(index).toStructuredText('preserve-whitespace');
    let current: ViewLine | null = null;
    stext.walk({
      beginLine(bbox, wmode) {
        current = wmode === 0 ? { text: '', bbox: bbox as Rect, rtl: false } : null;
      },
      onChar(c) {
        if (current) current.text += c;
      },
      endLine() {
        if (current && current.text.trim()) {
          current.rtl = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(current.text);
          lines.push(current);
        }
        current = null;
      },
    });
    stext.destroy();
    return lines;
  }

  /** Quads of the text between two points (a text selection), in page space. */
  highlight(index: number, from: [number, number], to: [number, number]): number[][] {
    const stext = this.page(index).toStructuredText('preserve-whitespace');
    const quads = stext.highlight(from, to, 500);
    stext.destroy();
    return quads.map((q) => [...q]);
  }

  private pageTexts = new Map<number, PageText>();

  /** Editable text blocks of a page, and whether it looks like a scan. */
  blocks(index: number): PageText {
    let t = this.pageTexts.get(index);
    if (!t) {
      t = pageText(this.page(index), index);
      this.pageTexts.set(index, t);
    }
    return t;
  }

  /** The embedded font file a browser can load, for showing existing text in its own font. */
  fontFile(index: number, name: string): FontFile | null {
    try {
      // The text this font draws on the page decides between fonts that share a name.
      const text = this.blocks(index)
        .blocks.filter((b) => b.font.name === name)
        .map((b) => b.text)
        .join('');
      const file = embeddedFontFile(this.page(index), name, text);
      if (!file) return null;
      // The browser needs the bytes and the unicode-range only.
      return { data: file.data, format: file.format, unicodeRange: file.unicodeRange };
    } catch {
      return null;
    }
  }

  /** True when `text` cannot be drawn with the font of the text under `quads`. */
  needsFallback(index: number, quads: Quad[], text: string, fontName?: string): boolean {
    return needsFallback(this.page(index), quads, text, fontName);
  }

  close() {
    for (const p of this.pages.values()) p.destroy();
    this.pages.clear();
    this.doc.destroy();
  }
}
