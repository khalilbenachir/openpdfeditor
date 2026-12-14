/**
 * Read-only helpers for the viewer: open a file, list page sizes, render a
 * page to RGBA pixels, and get text lines for the selectable text layer.
 * Runs in the browser's Web Worker; nothing here changes the PDF.
 */
import * as mupdf from 'mupdf';
import { embeddedFontFile, needsFallback, pageText, type FontFile, type PageText } from './blocks';

export type { FontFile, PageText, TextBlock } from './blocks';
import type { Quad, Rect } from './schema';
import {
  drawImage,
  findImageDraws,
  imagePng,
  pageImages,
  readContent,
  removeDraw,
  writeContent,
  type PageImage,
} from './images';
import { onState } from './forms';

export type { PageImage } from './images';

/** A form field widget, for the editor's fill-in layer (page space). */
export type FieldView = {
  name: string;
  type: 'text' | 'checkbox' | 'radiobutton' | 'combobox' | 'listbox';
  rect: Rect;
  value: string;
  /** Check boxes and radio buttons: the value meaning "on" for this widget. */
  onValue?: string;
  options?: string[];
  multiline?: boolean;
  maxLen?: number;
  readOnly: boolean;
  /** Font size from the field (0 = auto). */
  fontSize: number;
};

export type OpenResult =
  | {
      status: 'ok';
      pageCount: number;
      sizes: [number, number][];
      title?: string;
      /** The file has form fields to fill. */
      hasForm: boolean;
    }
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
    const fields = doc.asPDF()?.getTrailer().get('Root', 'AcroForm', 'Fields');
    const hasForm = !!fields && fields.isArray() && fields.length > 0;
    return { result: { status: 'ok', pageCount, sizes, title, hasForm }, doc: view };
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

  /**
   * Render at `scale` pixels per point. Returns RGBA pixels copied out of WASM memory.
   * `hideImages` leaves out images of the page (pageImages() indexes) that the editor draws itself.
   */
  render(
    index: number,
    scale: number,
    hideImages: number[] = [],
  ): { width: number; height: number; pixels: Uint8ClampedArray } {
    const page = hideImages.length ? this.withoutImages(index, hideImages) : this.page(index);
    const [x0, y0, x1, y1] = page.getBounds();
    const area = (x1 - x0) * (y1 - y0) * scale * scale;
    const s = area > MAX_PIXELS ? scale * Math.sqrt(MAX_PIXELS / area) : scale;
    const pixmap = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, true, true);
    const width = pixmap.getWidth();
    const height = pixmap.getHeight();
    const pixels = new Uint8ClampedArray(pixmap.getPixels());
    pixmap.destroy();
    if (hideImages.length) page.destroy();
    return { width, height, pixels };
  }

  private pdfPage(index: number): mupdf.PDFPage {
    const page = this.page(index);
    if (!(page instanceof mupdf.PDFPage)) throw new Error('Not a PDF page');
    return page;
  }

  /** A copy of one page, in a document of its own, without some of its images. */
  private withoutImages(index: number, hide: number[]): mupdf.PDFPage {
    const src = this.doc.asPDF()!;
    const tmp = new mupdf.PDFDocument();
    tmp.graftPage(0, src, index);
    const page = tmp.loadPage(0) as mupdf.PDFPage;
    let content = readContent(page);
    const draws = findImageDraws(page, content);
    // From the last one, so earlier spans stay valid.
    for (const d of [...draws].reverse())
      if (hide.includes(d.index)) content = removeDraw(content, d);
    writeContent(tmp, page, content);
    return tmp.loadPage(0) as mupdf.PDFPage;
  }

  /** Images the page content draws. */
  images(index: number): PageImage[] {
    try {
      return pageImages(this.pdfPage(index));
    } catch {
      return [];
    }
  }

  /** One image of a page as PNG bytes (soft mask applied), or null. */
  imagePng(index: number, image: number): Uint8Array | null {
    const page = this.pdfPage(index);
    const draw = findImageDraws(page)[image];
    if (!draw) return null;
    const img = drawImage(this.doc.asPDF()!, page, draw);
    return img ? imagePng(img) : null;
  }

  /** Form fields of a page that a person can fill (not buttons or signatures). */
  fields(index: number): FieldView[] {
    const page = this.page(index);
    if (!(page instanceof mupdf.PDFPage)) return [];
    const out: FieldView[] = [];
    for (const w of page.getWidgets()) {
      const type = w.getFieldType();
      if (!['text', 'checkbox', 'radiobutton', 'combobox', 'listbox'].includes(type)) continue;
      if (w.getFlags() & mupdf.PDFAnnotation.IS_HIDDEN) continue;
      let fontSize: number;
      try {
        fontSize = w.getDefaultAppearance().size;
      } catch {
        fontSize = 0;
      }
      out.push({
        name: w.getName(),
        type: type as FieldView['type'],
        rect: w.getBounds() as Rect,
        value: w.getValue(),
        onValue: w.isCheckbox() || w.isRadioButton() ? onState(w) : undefined,
        options: w.isChoice() ? w.getOptions() : undefined,
        multiline: w.isText() ? w.isMultiline() : undefined,
        maxLen: w.isText() ? w.getMaxLen() || undefined : undefined,
        readOnly: w.isReadOnly(),
        fontSize,
      });
    }
    return out;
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
