/**
 * Spike: can MuPDF.js change existing text in real PDFs?
 *
 * For each corpus file: find the first page with text, pick its longest line,
 * redact that line (removing only the text), and draw replacement text in the
 * same place with (a) the embedded font if it has every glyph, (b) a
 * metric-compatible fallback (Arimo/Tinos/Cousine), or (c) Noto for Arabic.
 * Arabic and fallback fonts are shaped with HarfBuzz.
 *
 * Throwaway code. Phase 2 rewrites what works inside packages/pdf-ops.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import * as hb from 'harfbuzzjs';
import * as mupdf from 'mupdf';

const root = join(import.meta.dirname, '..');
const corpus = join(root, '../../corpus');
const outDir = join(root, 'out');
const fontDir = join(root, 'fonts');

const FILES = [
  'public/irs-w9-form.pdf',
  'public/nist-sp800-63b-large.pdf',
  'public/nist-sp800-53r5-large.pdf',
  'public/invoice-generated.pdf',
  'public/flyer-designed-webfonts.pdf',
  'public/scanned-page-generated.pdf',
  'public/wikipedia-ar-rabat.pdf',
  'public/wikipedia-ar-en-mixed-pdf-article.pdf',
  'private/arxiv-bert-two-column.pdf',
  'private/un-resolution-ar-word.pdf',
];

const LATIN_REPLACEMENT = 'Edited by OpenPDFEditor 123';
const ARABIC_REPLACEMENT = 'تم التعديل بواسطة المحرر';
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;

type Char = { c: string; origin: mupdf.Point; font: mupdf.Font; size: number; color: mupdf.Color };
type Line = { bbox: mupdf.Rect; chars: Char[]; text: string };

type Result = {
  file: string;
  pages: number;
  producer: string;
  page?: number;
  oldText?: string;
  fontName?: string;
  path?: 'a: embedded' | 'b: metric fallback' | 'c: Noto';
  fontSize?: number;
  fittedSize?: number;
  oldGone?: boolean;
  newFound?: boolean;
  ms?: number;
  note: string;
};

// ---------- helpers ----------

function invert([a, b, c, d, e, f]: mupdf.Matrix): mupdf.Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

function collectLines(page: mupdf.PDFPage): Line[] {
  const lines: Line[] = [];
  let current: Line | null = null;
  page.toStructuredText('preserve-spans,preserve-whitespace').walk({
    beginLine(bbox) {
      current = { bbox, chars: [], text: '' };
    },
    onChar(c, origin, font, size, _quad, color) {
      current?.chars.push({ c, origin, font, size, color });
    },
    endLine() {
      if (current) {
        current.text = current.chars.map((ch) => ch.c).join('');
        lines.push(current);
      }
      current = null;
    },
  });
  return lines;
}

function pickLine(lines: Line[]): Line | undefined {
  return lines
    .filter((l) => l.text.trim().length >= 12)
    .sort((x, y) => y.text.trim().length - x.text.trim().length)[0];
}

function fallbackFontFile(fontName: string, text: string): { file: string; path: Result['path'] } {
  if (ARABIC.test(text)) return { file: 'NotoNaskhArabic.ttf', path: 'c: Noto' };
  const n = fontName.toLowerCase();
  if (/times|serif|roman|georgia|cambria|garamond|minion|cmr|nimbusrom/.test(n) && !/sans/.test(n))
    return { file: 'Tinos-Regular.ttf', path: 'b: metric fallback' };
  if (/courier|mono|consol|cmtt/.test(n))
    return { file: 'Cousine-Regular.ttf', path: 'b: metric fallback' };
  return { file: 'Arimo.ttf', path: 'b: metric fallback' };
}

type Glyph = { gid: number; x: number; y: number }; // positions in em units from the pen start

/** Shape with HarfBuzz (handles Arabic joining and right-to-left order). */
function shapeWithHarfBuzz(
  fontBytes: Uint8Array,
  text: string,
): { glyphs: Glyph[]; width: number } {
  const blob = new hb.Blob(fontBytes);
  const face = new hb.Face(blob, 0);
  const font = new hb.Font(face);
  const buffer = new hb.Buffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  hb.shape(font, buffer);
  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  const upem = face.upem;
  const glyphs: Glyph[] = [];
  let pen = 0;
  infos.forEach((info, i) => {
    const p = positions[i]!;
    glyphs.push({ gid: info.codepoint, x: (pen + p.xOffset) / upem, y: p.yOffset / upem });
    pen += p.xAdvance;
  });
  return { glyphs, width: pen / upem };
}

/** No shaping: one glyph per character from the font's own cmap (enough for Latin). */
function layoutSimple(font: mupdf.Font, text: string): { glyphs: Glyph[]; width: number } | null {
  const glyphs: Glyph[] = [];
  let pen = 0;
  for (const ch of text) {
    const gid = font.encodeCharacter(ch);
    if (gid <= 0 && ch !== ' ') return null; // glyph missing from the (subset) font
    glyphs.push({ gid, x: pen, y: 0 });
    pen += font.advanceGlyph(gid);
  }
  return { glyphs, width: pen };
}

function hex4(n: number) {
  return n.toString(16).padStart(4, '0');
}

/** Draw glyphs into the page as a new content stream with an Identity-H Type0 font. */
function drawGlyphs(
  doc: mupdf.PDFDocument,
  page: mupdf.PDFPage,
  font: mupdf.Font,
  glyphs: Glyph[],
  originFitz: mupdf.Point,
  size: number,
  color: mupdf.Color,
) {
  const fontRef = doc.addFont(font);
  const pageObj = page.getObject();
  let resources = pageObj.getInheritable('Resources');
  if (resources.isNull()) {
    resources = doc.newDictionary();
    pageObj.put('Resources', resources);
  }
  let fonts = resources.get('Font');
  if (fonts.isNull()) {
    fonts = doc.newDictionary();
    resources.put('Font', fonts);
  }
  const name = `FOPE${Date.now() % 100000}`;
  fonts.put(name, fontRef);

  // Text matrix: glyph space (y up) placed at the fitz origin (y down), then into PDF space.
  const toPdf = invert(page.getTransform());
  const rgb =
    color.length === 3 ? color : color.length === 1 ? [color[0], color[0], color[0]] : [0, 0, 0];
  let ops = `q BT /${name} 1 Tf ${rgb.map((v) => (v ?? 0).toFixed(3)).join(' ')} rg\n`;
  for (const g of glyphs) {
    const fitzTm: mupdf.Matrix = [
      size,
      0,
      0,
      -size,
      originFitz[0] + g.x * size,
      originFitz[1] - g.y * size,
    ];
    const tm = mupdf.Matrix.concat(fitzTm, toPdf);
    ops += `${tm.map((v) => v.toFixed(3)).join(' ')} Tm <${hex4(g.gid)}> Tj\n`;
  }
  ops += 'ET Q\n';

  const before = doc.addStream('q\n', {});
  const after = doc.addStream('Q\n' + ops, {});
  const contents = pageObj.get('Contents');
  const array = doc.newArray();
  array.push(before);
  if (contents.isArray()) contents.forEach((c) => array.push(c));
  else if (!contents.isNull()) array.push(contents);
  array.push(after);
  pageObj.put('Contents', array);
}

function renderCrop(page: mupdf.Page, rect: mupdf.Rect, file: string) {
  const scale = 2;
  const pad = 24;
  const [x0, y0, x1, y1] = [rect[0] - pad, rect[1] - pad, rect[2] + pad, rect[3] + pad];
  const w = Math.ceil((x1 - x0) * scale);
  const h = Math.ceil((y1 - y0) * scale);
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  pix.clear(255);
  const ctm = mupdf.Matrix.concat(
    mupdf.Matrix.translate(-x0, -y0),
    mupdf.Matrix.scale(scale, scale),
  );
  const dev = new mupdf.DrawDevice(ctm, pix);
  page.run(dev, mupdf.Matrix.identity);
  dev.close();
  writeFileSync(file, pix.asPNG());
}

function renderPage(page: mupdf.Page, file: string) {
  writeFileSync(
    file,
    page.toPixmap(mupdf.Matrix.scale(1.5, 1.5), mupdf.ColorSpace.DeviceRGB, false).asPNG(),
  );
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

// ---------- corpus prep ----------

/** A scanned page has no text at all: rasterize the invoice and wrap the image in a new PDF. */
function makeScannedPage() {
  const target = join(corpus, 'public/scanned-page-generated.pdf');
  if (existsSync(target)) return;
  const src = mupdf.Document.openDocument(
    readFileSync(join(corpus, 'public/invoice-generated.pdf')),
    'application/pdf',
  );
  const page = src.loadPage(0);
  const [, , pw, ph] = page.getBounds();
  const pix = page.toPixmap(
    mupdf.Matrix.scale(150 / 72, 150 / 72),
    mupdf.ColorSpace.DeviceGray,
    false,
  );
  const doc = new mupdf.PDFDocument();
  const img = doc.addImage(new mupdf.Image(pix));
  const res = doc.newDictionary();
  const xobj = doc.newDictionary();
  xobj.put('Im0', img);
  res.put('XObject', xobj);
  const pageObj = doc.addPage([0, 0, pw, ph], 0, res, `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`);
  doc.insertPage(-1, pageObj);
  writeFileSync(target, doc.saveToBuffer('compress').asUint8Array());
}

// ---------- main ----------

function processFile(rel: string): Result {
  const started = performance.now();
  const bytes = readFileSync(join(corpus, rel));
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf').asPDF()!;
  const res: Result = {
    file: rel,
    pages: doc.countPages(),
    producer: doc.getMetaData('info:Producer') ?? '',
    note: '',
  };
  const dir = join(outDir, basename(rel, '.pdf'));
  mkdirSync(dir, { recursive: true });

  let pageNo = -1;
  let line: Line | undefined;
  for (let i = 0; i < Math.min(res.pages, 5) && !line; i++) {
    const candidate = pickLine(collectLines(doc.loadPage(i) as mupdf.PDFPage));
    if (candidate) {
      pageNo = i;
      line = candidate;
    }
  }
  if (!line) {
    res.note = 'No text on the first 5 pages (scanned or image-only). Needs OCR first.';
    renderPage(doc.loadPage(0), join(dir, 'before.png'));
    return res;
  }
  res.page = pageNo + 1;
  res.oldText = norm(line.text);
  const first = line.chars.find((c) => c.c.trim()) ?? line.chars[0]!;
  res.fontName = first.font.getName();
  res.fontSize = Math.round(first.size * 10) / 10;
  writeFileSync(
    join(dir, 'line.json'),
    JSON.stringify(
      {
        text: line.text,
        bbox: line.bbox,
        font: res.fontName,
        size: first.size,
        color: first.color,
      },
      null,
      2,
    ),
  );

  const page = doc.loadPage(pageNo) as mupdf.PDFPage;
  renderPage(page, join(dir, 'before.png'));
  renderCrop(page, line.bbox, join(dir, 'before-crop.png'));

  const isArabic = ARABIC.test(line.text);
  const replacement = isArabic ? ARABIC_REPLACEMENT : LATIN_REPLACEMENT;

  // Pick the font and lay out the glyphs.
  let font: mupdf.Font;
  let layout: { glyphs: Glyph[]; width: number } | null = null;
  if (!isArabic) {
    try {
      layout = layoutSimple(first.font, replacement);
    } catch {
      layout = null;
    }
  }
  if (layout) {
    font = first.font;
    res.path = 'a: embedded';
  } else {
    const fb = fallbackFontFile(res.fontName, replacement);
    const fontBytes = readFileSync(join(fontDir, fb.file));
    font = new mupdf.Font(fb.file, fontBytes);
    layout = shapeWithHarfBuzz(new Uint8Array(fontBytes), replacement);
    res.path = fb.path;
  }

  // Fit: shrink the size until the new text is no wider than the old line.
  const lineWidth = line.bbox[2] - line.bbox[0];
  let size = first.size;
  if (layout.width * size > lineWidth) size = Math.max(lineWidth / layout.width, first.size * 0.5);
  res.fittedSize = Math.round(size * 10) / 10;

  // Right-to-left lines start at the right edge.
  const lastOrigin = line.chars[line.chars.length - 1]!.origin;
  const baselineY = first.origin[1];
  const startX = isArabic
    ? Math.max(line.bbox[2], lastOrigin[0]) - layout.width * size
    : first.origin[0];

  // 1. Redact the line: remove its text only, keep images and line art.
  // Shrink the box vertically so tall glyphs on neighbouring lines are not caught.
  const [bx0, by0, bx1, by1] = line.bbox;
  const inset = (by1 - by0) * 0.25;
  const annot = page.createAnnotation('Redact');
  annot.setRect([bx0, by0 + inset, bx1, by1 - inset]);
  page.applyRedactions(
    false,
    mupdf.PDFPage.REDACT_IMAGE_NONE,
    mupdf.PDFPage.REDACT_LINE_ART_NONE,
    mupdf.PDFPage.REDACT_TEXT_REMOVE,
  );

  // 2. Draw the replacement.
  try {
    drawGlyphs(doc, page, font, layout.glyphs, [startX, baselineY], size, first.color);
  } catch (e) {
    res.note = `Drawing failed: ${(e as Error).message}`;
    return res;
  }

  // Copy out of WASM memory: a view into it is detached as soon as MuPDF grows its heap.
  const saved = doc.saveToBuffer('garbage,compress').asUint8Array().slice();
  writeFileSync(join(dir, 'edited.pdf'), saved);

  // 3. Check the result by re-opening the saved file.
  const check = mupdf.Document.openDocument(saved, 'application/pdf');
  const checkPage = check.loadPage(pageNo);
  const textAfter = norm(checkPage.toStructuredText('preserve-whitespace').asText());
  res.oldGone = !textAfter.includes(res.oldText);
  res.newFound = textAfter.includes(norm(replacement));
  renderPage(checkPage, join(dir, 'after.png'));
  renderCrop(checkPage, line.bbox, join(dir, 'after-crop.png'));
  res.ms = Math.round(performance.now() - started);
  return res;
}

mkdirSync(outDir, { recursive: true });
makeScannedPage();
const results: Result[] = [];
for (const rel of FILES) {
  if (!existsSync(join(corpus, rel))) {
    results.push({ file: rel, pages: 0, producer: '', note: 'missing from corpus' });
    continue;
  }
  try {
    results.push(processFile(rel));
  } catch (e) {
    results.push({ file: rel, pages: 0, producer: '', note: `ERROR: ${(e as Error).message}` });
  }
  console.log(JSON.stringify(results[results.length - 1]));
}
writeFileSync(join(outDir, 'results.json'), JSON.stringify(results, null, 2));
