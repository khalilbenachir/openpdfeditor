/**
 * apply(): run an edit list on a PDF once and return the new file.
 * Runs unchanged in Node (workers) and in a browser Web Worker.
 */
import * as mupdf from 'mupdf';
import { embeddedFontFile, fontInfo } from './blocks';
import { coverage, postscriptName } from './sfnt';
import {
  PageWriter,
  insetQuadVertically,
  nums,
  pointInRect,
  quadBounds,
  transformPoint,
  unionRects,
  utf16Hex,
} from './content';
import {
  drawImage,
  findImageDraws,
  insideClip,
  matchDraw,
  movedClip,
  movedMatrix,
  pageDelta,
  placement,
  readContent,
  redrawInPlace,
  removeDraw,
  writeContent,
} from './images';
import { onState } from './forms';
import { pickFallbackFont, type FallbackHints, type FontLoader } from './fonts';
import {
  EditList,
  Op,
  OPS_SCHEMA_VERSION,
  type Color,
  type OpInput,
  type Point,
  type Quad,
  type Rect,
} from './schema';
import {
  hasArabic,
  layoutMixed,
  type FallbackFont,
  layoutFallback,
  resolveDirection,
  wrap,
  type LaidOutLine,
} from './text';

export type ApplyOptions = {
  /** Image bytes for addImage operations, by asset key. */
  assets?: Record<string, Uint8Array>;
  /** Loads fallback fonts. In Node use `nodeFontLoader` from "@ope/pdf-ops/node". */
  loadFont?: FontLoader;
  /** Password for encrypted files. Never leaves the device. */
  password?: string;
};

export type OpReport = {
  index: number;
  type: Op['type'];
  /** True when the requested (embedded) font could not be used and a fallback was drawn. */
  fontReplaced?: boolean;
  fontsUsed?: string[];
  /** Final font size after shrink-to-fit. */
  size?: number;
  warnings: string[];
};

export type ApplyResult = { pdf: Uint8Array; reports: OpReport[] };

export class PdfOpsError extends Error {
  constructor(
    message: string,
    readonly opIndex?: number,
  ) {
    super(message);
    this.name = 'PdfOpsError';
  }
}

type CharInfo = {
  c: string;
  origin: Point;
  font: mupdf.Font;
  size: number;
  color: Color;
  rect: Rect;
};

/** Characters of the page whose centre lies inside one of the quads. */
function charsInQuads(page: mupdf.PDFPage, quads: Quad[]): CharInfo[] {
  const rects = quads.map(quadBounds);
  const out: CharInfo[] = [];
  page.toStructuredText('preserve-spans,preserve-whitespace').walk({
    onChar(c, origin, font, size, quad, color) {
      const r = quadBounds(quad as unknown as Quad);
      const centre: Point = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
      if (rects.some((rect) => pointInRect(centre, rect))) {
        const rgb: Color =
          color.length >= 3
            ? [color[0]!, color[1]!, color[2]!]
            : color.length === 1
              ? [color[0]!, color[0]!, color[0]!]
              : [0, 0, 0];
        out.push({ c, origin, font, size, color: rgb, rect: r });
      }
    },
  });
  return out;
}

/** Remove the original glyphs under the quads. Images and vector graphics stay. */
function redactText(page: mupdf.PDFPage, quads: Quad[]): number {
  // Inset vertically so tall glyphs from neighbouring lines are not caught (seen in Word Arabic files).
  const inset = quads.map((q) => insetQuadVertically(q, 0.2));
  const annot = page.createAnnotation('Redact');
  annot.setRect(unionRects(inset.map(quadBounds)));
  annot.setQuadPoints(inset as unknown as mupdf.Quad[]);
  page.applyRedactions(
    false,
    mupdf.PDFPage.REDACT_IMAGE_NONE,
    mupdf.PDFPage.REDACT_LINE_ART_NONE,
    mupdf.PDFPage.REDACT_TEXT_REMOVE,
  );
  return charsInQuads(page, quads).filter((c) => c.c.trim()).length;
}

class Session {
  readonly doc: mupdf.PDFDocument;
  private writers = new Map<number, PageWriter>();
  private fontBytes = new Map<string, Uint8Array>();
  private fontRefs = new Map<string, mupdf.PDFObject>();
  private pageCache = new Map<number, mupdf.PDFPage>();

  constructor(
    pdf: Uint8Array,
    readonly options: ApplyOptions,
  ) {
    const doc = mupdf.Document.openDocument(pdf, 'application/pdf').asPDF();
    if (!doc) throw new PdfOpsError('Not a PDF file');
    if (doc.needsPassword()) {
      if (!options.password || !doc.authenticatePassword(options.password)) {
        throw new PdfOpsError('This PDF is password protected');
      }
    }
    this.doc = doc;
  }

  page(index: number): mupdf.PDFPage {
    if (index >= this.doc.countPages()) {
      throw new PdfOpsError(
        `Page ${index} does not exist (the file has ${this.doc.countPages()} pages)`,
      );
    }
    let p = this.pageCache.get(index);
    if (!p) {
      p = this.doc.loadPage(index);
      this.pageCache.set(index, p);
    }
    return p;
  }

  writer(index: number): PageWriter {
    let w = this.writers.get(index);
    if (!w) {
      w = new PageWriter(this.doc, this.page(index));
      this.writers.set(index, w);
    }
    return w;
  }

  /** Before page structure changes, write pending content and forget cached pages. */
  flushAll() {
    for (const w of this.writers.values()) w.flush();
    this.writers.clear();
    this.pageCache.clear();
  }

  async font(file: string): Promise<Uint8Array> {
    let bytes = this.fontBytes.get(file);
    if (!bytes && file.startsWith('asset:')) {
      bytes = this.options.assets?.[file.slice(6)];
      if (!bytes) throw new PdfOpsError(`Missing font asset ${file.slice(6)}`);
      this.fontBytes.set(file, bytes);
    }
    if (!bytes) {
      if (!this.options.loadFont)
        throw new PdfOpsError(`No font loader given (needed for ${file})`);
      bytes = await this.options.loadFont(file);
      this.fontBytes.set(file, bytes);
    }
    return bytes;
  }

  fontRef(key: string, make: () => mupdf.Font): mupdf.PDFObject {
    let ref = this.fontRefs.get(key);
    if (!ref) {
      ref = this.doc.addFont(make());
      this.fontRefs.set(key, ref);
    }
    return ref;
  }

  finish(): Uint8Array {
    this.flushAll();
    this.doc.subsetFonts();
    // Copy out of WASM memory: views into it are detached when MuPDF grows its heap.
    return this.doc.saveToBuffer('garbage,compress').asUint8Array().slice();
  }
}

type TextOp = {
  text: string;
  font: {
    source: 'embedded' | 'fallback';
    family: string;
    weight: number;
    italic: boolean;
    asset?: string;
  };
  size: number;
  color: Color;
  dir: 'ltr' | 'rtl' | 'auto';
  lineHeight: number;
};

type Layout = {
  lines: LaidOutLine[];
  dir: 'ltr' | 'rtl';
  embedded?: mupdf.Font;
  fontsUsed: string[];
  fontReplaced: boolean;
};

/** Lay out text lines, trying the embedded font first when asked to. */
async function layoutText(
  s: Session,
  op: TextOp,
  original: CharInfo | undefined,
  maxWidthEm: number | null,
  own?: { font: mupdf.Font; covered?: Set<number> } | null,
): Promise<Layout> {
  const dir = resolveDirection(op.text, op.dir);
  const wantEmbedded = op.font.source === 'embedded' && original !== undefined;

  const split = (measure: (t: string) => number) =>
    maxWidthEm === null ? op.text.split('\n') : wrap(op.text, maxWidthEm, measure);

  // Name-based detection first (Poppins says "serif" in its flags, Helvetica Neue says nothing).
  const info = original ? fontInfo(original.font) : null;
  const hints: FallbackHints = info
    ? {
        serif: info.family === 'serif',
        mono: info.family === 'mono',
        bold: info.bold,
        italic: info.italic,
      }
    : {};
  const family =
    op.font.source === 'embedded' && original ? original.font.getName() : op.font.family;
  const spec = { family, weight: op.font.weight, italic: op.font.italic };
  const latinFile = pickFallbackFont(spec, 'latin', hints);
  const arabicFile = pickFallbackFont(spec, 'arabic', hints);
  const latin = { file: latinFile, bytes: await s.font(latinFile) };
  const arabic = {
    file: arabicFile,
    bytes: hasArabic(op.text) ? await s.font(arabicFile) : latin.bytes,
  };
  // The real family given as a font file (uploaded or loaded by name), then the look-alike.
  const fallbacks: FallbackFont[] = [];
  if (op.font.asset) {
    const bytes = await s.font(`asset:${op.font.asset}`);
    fallbacks.push({ file: `asset:${op.font.asset}`, bytes, covered: coverage(bytes) });
  }
  fallbacks.push(latin);
  if ((wantEmbedded || op.font.asset) && !hasArabic(op.text)) {
    // The font file found by name (with a Unicode map and known outlines), else the glyphs' font.
    const font = wantEmbedded ? (own?.font ?? original!.font) : null;
    const covered = own?.covered;
    const measure = (t: string) => layoutMixed(font, t, fallbacks, covered).width;
    const lines = split(measure).map((t) => layoutMixed(font, t, fallbacks, covered));
    const lookAlikeUsed = lines.some((l) => l.pieces.some((p) => p.font === latin.file));
    const used = new Set(
      lines.flatMap((l) => l.pieces.map((p) => (p.font === 'embedded' ? font!.getName() : p.font))),
    );
    return {
      lines,
      dir,
      embedded: font ?? undefined,
      fontsUsed: [...used],
      fontReplaced: lookAlikeUsed,
    };
  }

  const measure = (t: string) => layoutFallback(t, dir, latin, arabic).width;
  const lines = split(measure).map((t) => layoutFallback(t, dir, latin, arabic));
  const used = new Set(lines.flatMap((l) => l.pieces.map((p) => p.font)));
  return { lines, dir, fontsUsed: [...used], fontReplaced: wantEmbedded };
}

/** Draw laid-out lines. `lineX(i)` gives each line's left edge; y is the first baseline. */
async function drawLines(
  s: Session,
  w: PageWriter,
  layout: Layout,
  size: number,
  lineX: (i: number, width: number) => number,
  baseline: number,
  lineHeight: number,
  color: Color,
  opacity = 1,
) {
  const gs = w.opacityState(opacity);
  let out = `q ${gs ? `/${gs} gs ` : ''}BT ${nums(...color)} rg\n`;
  for (const [i, line] of layout.lines.entries()) {
    const x0 = lineX(i, line.width * size);
    const y0 = baseline + i * size * lineHeight;
    out += `/Span <</ActualText <${utf16Hex(line.text)}>>> BDC\n`;
    for (const piece of line.pieces) {
      let ref: mupdf.PDFObject;
      if (piece.font === 'embedded') {
        const f = layout.embedded!;
        ref = s.fontRef(`embedded:${f.getName()}`, () => f);
      } else {
        const file = piece.font;
        const bytes = await s.font(file);
        // A font file the caller gave is named after itself in the PDF ("Poppins-SemiBold").
        const label = file.startsWith('asset:') ? (postscriptName(bytes) ?? file.slice(6)) : file;
        ref = s.fontRef(file, () => new mupdf.Font(label, bytes));
      }
      const name = w.resource(
        'Font',
        ref,
        piece.font === 'embedded' ? `e:${layout.embedded!.getName()}` : piece.font,
      );
      out += `/${name} 1 Tf\n`;
      // Right-to-left runs are written in logical order (rightmost glyph first), as Word and
      // browsers do, so text extraction, copy and search read them correctly.
      const rtlPiece = hasArabic(piece.text);
      const glyphs = rtlPiece ? [...piece.glyphs].reverse() : piece.glyphs;
      for (const g of glyphs) {
        // Glyph space (y up) at the page-space pen position (y down), then into PDF space.
        const fitz: mupdf.Matrix = [size, 0, 0, -size, x0 + g.x * size, y0 - g.y * size];
        const tm = mupdf.Matrix.concat(fitz, w.toPdf);
        out += `${nums(...tm)} Tm <${g.gid.toString(16).padStart(4, '0')}> Tj\n`;
      }
    }
    out += 'EMC\n';
  }
  out += 'ET Q';
  w.push(out);
}

function pathContent(
  w: PageWriter,
  segments: Extract<Op, { type: 'addPath' }>['segments'],
): string {
  const p = (pt: Point) => nums(...transformPoint(pt, w.toPdf));
  return segments
    .map((seg) => {
      switch (seg.op) {
        case 'M':
          return `${p(seg.to)} m`;
        case 'L':
          return `${p(seg.to)} l`;
        case 'C':
          return `${p(seg.c1)} ${p(seg.c2)} ${p(seg.to)} c`;
        case 'Z':
          return 'h';
      }
    })
    .join('\n');
}

/** Size of a sticky-note icon, in points (Acrobat uses about 20). */
export const NOTE_SIZE = 20;

/** Every widget of the field with this full name, on every page. */
function fieldWidgets(doc: mupdf.PDFDocument, name: string): mupdf.PDFWidget[] {
  const out: mupdf.PDFWidget[] = [];
  for (let i = 0; i < doc.countPages(); i++) {
    for (const w of doc.loadPage(i).getWidgets()) if (w.getName() === name) out.push(w);
  }
  return out;
}

const CAP = { butt: 0, round: 1, square: 2 } as const;
const JOIN = { miter: 0, round: 1, bevel: 2 } as const;
const MARK = { highlight: 'Highlight', underline: 'Underline', strikeout: 'StrikeOut' } as const;

async function runOp(s: Session, op: Op, index: number): Promise<OpReport> {
  const report: OpReport = { index, type: op.type, warnings: [] };

  switch (op.type) {
    case 'addText': {
      const w = s.writer(op.page);
      const layout = await layoutText(s, op, undefined, null);
      const rtl = layout.dir === 'rtl';
      await drawLines(
        s,
        w,
        layout,
        op.size,
        (_i, width) => {
          if (op.width === undefined) return rtl ? op.at[0] - width : op.at[0];
          const left = op.at[0];
          const right = op.at[0] + op.width;
          if (op.align === 'center') return (left + right - width) / 2;
          const atEnd = (op.align === 'end') !== rtl;
          return atEnd ? right - width : left;
        },
        op.at[1],
        op.lineHeight,
        op.color,
        op.opacity,
      );
      report.fontsUsed = layout.fontsUsed;
      report.size = op.size;
      break;
    }

    case 'replaceText':
    case 'moveText': {
      const page = s.page(op.page);
      const original = charsInQuads(page, op.quads).filter((c) => c.c.trim());
      // Prefer the font the caller named (a block's main font), else the first glyph's.
      const named = op.font.source === 'embedded' ? op.font.family.replace(/^[A-Z]{6}\+/, '') : '';
      const first =
        original.find((c) => named && c.font.getName().replace(/^[A-Z]{6}\+/, '') === named) ??
        original[0];
      const box = unionRects(op.quads.map(quadBounds));
      const boxWidth = box[2] - box[0];
      const wrapWidth = op.type === 'replaceText' && op.fit === 'wrap' ? boxWidth / op.size : null;
      let own: { font: mupdf.Font; covered?: Set<number> } | null = null;
      if (op.font.source === 'embedded') {
        const file = embeddedFontFile(page, op.font.family, original.map((c) => c.c).join(''));
        if (file) {
          try {
            own = { font: new mupdf.Font(op.font.family, file.data), covered: file.covered };
          } catch {
            own = null;
          }
        }
      }
      const layout = await layoutText(s, op, first, wrapWidth, own);
      let size = op.size;
      if (op.type === 'replaceText' && op.fit === 'shrink') {
        const widest = Math.max(...layout.lines.map((l) => l.width));
        if (widest * size > boxWidth) {
          size = Math.max((boxWidth / widest) * 0.999, op.size * 0.5);
          if (size === op.size * 0.5)
            report.warnings.push('Text is too long for its box even at half size');
        }
      }
      const left = redactText(page, op.quads);
      if (left > 0) report.warnings.push(`${left} original glyph(s) could not be removed`);
      // Redaction rewrote the page content: the writer must see the new content.
      const w = s.writer(op.page);
      const rtl = layout.dir === 'rtl';
      if (op.type === 'moveText') {
        await drawLines(
          s,
          w,
          layout,
          size,
          (_i, width) => (rtl ? op.to[0] - width : op.to[0]),
          op.to[1],
          op.lineHeight,
          op.color,
        );
      } else {
        const baseline = op.baseline ?? first?.origin[1] ?? box[3] - (box[3] - box[1]) * 0.22;
        const align = op.align;
        const lineX = (_i: number, width: number) => {
          const start = rtl ? box[2] - width : box[0];
          const end = rtl ? box[0] : box[2] - width;
          return align === 'center' ? (box[0] + box[2] - width) / 2 : align === 'end' ? end : start;
        };
        await drawLines(s, w, layout, size, lineX, baseline, op.lineHeight, op.color);
      }
      report.fontsUsed = layout.fontsUsed;
      report.fontReplaced = layout.fontReplaced;
      report.size = Math.round(size * 100) / 100;
      break;
    }

    case 'deleteText': {
      const left = redactText(s.page(op.page), op.quads);
      if (left > 0) report.warnings.push(`${left} original glyph(s) could not be removed`);
      break;
    }

    case 'addImage': {
      const bytes = s.options.assets?.[op.asset];
      if (!bytes) throw new PdfOpsError(`Missing image asset "${op.asset}"`, index);
      const w = s.writer(op.page);
      let image: mupdf.Image;
      try {
        image = new mupdf.Image(bytes);
      } catch {
        throw new PdfOpsError('Unsupported image format (use JPG or PNG)', index);
      }
      const ref = s.doc.addImage(image);
      const name = w.resource('XObject', ref, `img:${op.asset}`);
      const [x0, y0, x1, y1] = op.rect;
      const wdt = x1 - x0;
      const hgt = y1 - y0;
      // Unit square (y up) -> centred box (y down) -> rotate -> move to centre -> PDF space.
      let m: mupdf.Matrix = [wdt, 0, 0, -hgt, -wdt / 2, hgt / 2];
      m = mupdf.Matrix.concat(m, mupdf.Matrix.rotate(op.rotate));
      m = mupdf.Matrix.concat(m, mupdf.Matrix.translate((x0 + x1) / 2, (y0 + y1) / 2));
      m = mupdf.Matrix.concat(m, w.toPdf);
      const gs = w.opacityState(op.opacity);
      w.push(`q ${gs ? `/${gs} gs ` : ''}${nums(...m)} cm /${name} Do Q`);
      break;
    }

    case 'addPath': {
      if (!op.stroke && !op.fill) {
        report.warnings.push('Path has neither stroke nor fill; nothing drawn');
        break;
      }
      const w = s.writer(op.page);
      const parts: string[] = ['q'];
      const alpha = Math.min(op.stroke?.opacity ?? 1, op.fill?.opacity ?? 1);
      const gs = w.opacityState(alpha);
      if (gs) parts.push(`/${gs} gs`);
      if (op.stroke) {
        parts.push(
          `${nums(...op.stroke.color)} RG ${nums(op.stroke.width)} w ${CAP[op.stroke.cap]} J ${JOIN[op.stroke.join]} j`,
        );
      }
      if (op.fill) parts.push(`${nums(...op.fill.color)} rg`);
      parts.push(pathContent(w, op.segments));
      parts.push(op.stroke && op.fill ? 'B' : op.fill ? 'f' : 'S');
      parts.push('Q');
      w.push(parts.join('\n'));
      break;
    }

    case 'whiteout': {
      const w = s.writer(op.page);
      const [x0, y0, x1, y1] = op.rect;
      const pts: Point[] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ];
      const path = pts
        .map((p, i) => `${nums(...transformPoint(p, w.toPdf))} ${i === 0 ? 'm' : 'l'}`)
        .join(' ');
      w.push(`q ${nums(...op.color)} rg ${path} h f Q`);
      break;
    }

    case 'markText': {
      const page = s.page(op.page);
      const annot = page.createAnnotation(MARK[op.kind]);
      annot.setQuadPoints(op.quads as unknown as mupdf.Quad[]);
      annot.setColor(op.color);
      if (op.opacity < 1) annot.setOpacity(op.opacity);
      annot.update();
      break;
    }

    case 'editImage':
    case 'deleteImage': {
      const page = s.page(op.page);
      const content = readContent(page);
      const draw = matchDraw(page, findImageDraws(page, content), op.image, op.bbox);
      if (!draw) throw new PdfOpsError(`Image ${op.image} not found on page ${op.page}`, index);
      if (op.type === 'deleteImage') {
        writeContent(s.doc, page, removeDraw(content, draw));
        break;
      }
      const w = s.writer(op.page);
      let name: string | null = null;
      const delta = pageDelta(draw, op.rect, op.rotate, page);
      let m: mupdf.Matrix;
      if (op.asset) {
        const bytes = s.options.assets?.[op.asset];
        if (!bytes) throw new PdfOpsError(`Missing image asset "${op.asset}"`, index);
        let image: mupdf.Image;
        try {
          image = new mupdf.Image(bytes);
        } catch {
          throw new PdfOpsError('Unsupported image format (use JPG or PNG)', index);
        }
        name = w.resource('XObject', s.doc.addImage(image), `img:${op.asset}`);
        m = placement(op.rect, op.rotate, w.toPdf);
      } else {
        m = movedMatrix(draw, delta, page);
      }
      if (insideClip(draw, m)) {
        writeContent(
          s.doc,
          page,
          redrawInPlace(content, draw, m, name ? `/${name} Do` : undefined),
        );
        break;
      }
      // The image reaches past its clip (a cropped photo) or would leave it: draw it on top
      // of the page, cut by its clip box moved with it.
      if (!name) {
        const image = drawImage(s.doc, page, draw);
        if (!image) throw new PdfOpsError('This image cannot be moved out of its frame', index);
        name = w.resource('XObject', s.doc.addImage(image), `moved:${op.page}:${draw.index}`);
      }
      writeContent(s.doc, page, removeDraw(content, draw));
      w.push(`q ${movedClip(draw, delta, page)}${nums(...m)} cm /${name} Do Q`);
      report.warnings.push('Drawn on top of the page, with its frame');
      break;
    }

    case 'fillField': {
      const widgets = fieldWidgets(s.doc, op.name);
      if (!widgets.length) throw new PdfOpsError(`No form field called "${op.name}"`, index);
      for (const wd of widgets) {
        if (wd.isCheckbox() || wd.isRadioButton()) {
          const on = onState(wd);
          const want = typeof op.value === 'boolean' ? op.value : op.value === on;
          const isOn = wd.getValue() === on;
          // A radio button is turned off by choosing another one of its group.
          if (want !== isOn && (want || wd.isCheckbox())) wd.toggle();
        } else if (wd.isText()) {
          wd.setTextValue(String(op.value));
        } else if (wd.isChoice()) {
          wd.setChoiceValue(String(op.value));
        } else {
          report.warnings.push(`Field "${op.name}" cannot be filled`);
          continue;
        }
        wd.update();
      }
      break;
    }

    case 'flattenForm': {
      s.flushAll();
      s.doc.bake(false, true);
      break;
    }

    case 'addNote': {
      const page = s.page(op.page);
      const annot = page.createAnnotation('Text');
      const [x, y] = op.at;
      annot.setRect([x, y, x + NOTE_SIZE, y + NOTE_SIZE]);
      annot.setIcon('Comment');
      annot.setContents(op.text);
      annot.setColor(op.color);
      if (op.author) annot.setAuthor(op.author);
      annot.setModificationDate(new Date());
      annot.update();
      break;
    }

    case 'insertBlankPage': {
      s.flushAll();
      const count = s.doc.countPages();
      if (op.at > count)
        throw new PdfOpsError(`Cannot insert at ${op.at}: the file has ${count} pages`, index);
      const obj = s.doc.addPage([0, 0, op.width, op.height], 0, s.doc.newDictionary(), '');
      s.doc.insertPage(op.at === count ? -1 : op.at, obj);
      break;
    }

    case 'deletePage': {
      s.flushAll();
      if (s.doc.countPages() <= 1) throw new PdfOpsError('Cannot delete the only page', index);
      s.page(op.page);
      s.flushAll();
      s.doc.deletePage(op.page);
      break;
    }

    case 'rotatePage': {
      const page = s.page(op.page);
      s.flushAll();
      const obj = page.getObject();
      const current = obj.getInheritable('Rotate');
      const now = current.isNull() ? 0 : current.asNumber();
      obj.put('Rotate', (((now + op.angle) % 360) + 360) % 360);
      break;
    }

    case 'movePage': {
      s.flushAll();
      const count = s.doc.countPages();
      if (op.from >= count || op.to >= count)
        throw new PdfOpsError(`Page out of range (the file has ${count} pages)`, index);
      const order = [...Array(count).keys()];
      const [moved] = order.splice(op.from, 1);
      order.splice(op.to, 0, moved!);
      s.doc.rearrangePages(order);
      break;
    }
  }
  return report;
}

/**
 * Apply an edit list to a PDF. Operations run in order. Throws PdfOpsError
 * with the index of the operation that failed; the input is never modified.
 */
export async function apply(
  pdf: Uint8Array,
  edits: EditList | { version: number; ops: OpInput[] } | OpInput[],
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  const list = Array.isArray(edits) ? { version: OPS_SCHEMA_VERSION, ops: edits } : edits;
  const parsed = EditList.safeParse(list);
  if (!parsed.success) throw new PdfOpsError(`Invalid edit list: ${parsed.error.message}`);
  const session = new Session(pdf, options);
  const reports: OpReport[] = [];
  for (const [i, op] of parsed.data.ops.entries()) {
    try {
      reports.push(await runOp(session, op, i));
    } catch (e) {
      if (e instanceof PdfOpsError)
        throw e.opIndex === undefined ? new PdfOpsError(e.message, i) : e;
      throw new PdfOpsError(`Operation ${i} (${op.type}) failed: ${(e as Error).message}`, i);
    }
  }
  return { pdf: session.finish(), reports };
}

/** Validate one operation (for the editor, before it records it). */
export function parseOp(input: unknown): Op {
  return Op.parse(input);
}
