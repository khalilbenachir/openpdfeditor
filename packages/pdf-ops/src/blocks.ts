/**
 * Editable text blocks: what the editor selects when the user clicks existing
 * text. MuPDF gives characters grouped in lines and blocks; we split its blocks
 * into paragraphs a person would call "one piece of text" (a heading is not
 * part of the paragraph below it, table cells stay apart), and describe each
 * with the style needed to redraw it.
 */
import * as mupdf from 'mupdf';
import { buildCmap, coverage, hasTable, minimalPost, parseToUnicode, unicodeRange } from './sfnt';
import type { Color, Quad, Rect } from './schema';

export type BlockFont = {
  /** Font name without the subset prefix ("Calibri-Bold"). */
  name: string;
  family: 'sans' | 'serif' | 'mono';
  bold: boolean;
  italic: boolean;
};

export type BlockLine = {
  text: string;
  bbox: Rect;
  baseline: number;
};

export type TextBlock = {
  /** Stable within one page of one file: `${page}:${n}`. */
  id: string;
  /** Lines joined with "\n". */
  text: string;
  bbox: Rect;
  lines: BlockLine[];
  /** One quad per line, around that line's characters: what replaceText removes. */
  quads: Quad[];
  font: BlockFont;
  size: number;
  color: Color;
  /** Distance between baselines divided by the size (1.2 when there is one line). */
  lineHeight: number;
  align: 'start' | 'center' | 'end';
  rtl: boolean;
  /** The text the file gives us looks wrong (broken ToUnicode): warn instead of editing. */
  unreadable: boolean;
};

export type PageText = {
  blocks: TextBlock[];
  /** No text at all, but at least one image: probably a scan. */
  scanned: boolean;
};

type Char = {
  c: string;
  origin: [number, number];
  rect: Rect;
  font: mupdf.Font;
  size: number;
  color: Color;
};
type RawLine = { chars: Char[]; bbox: Rect };

const RTL_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const PRESENTATION_FORM = /[\ufb50-\ufdff\ufe70-\ufeff]/;
const ARABIC_ANY = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;
const BROKEN = /[\ufffd\ue000-\uf8ff]/;

const quadRect = (q: ArrayLike<number>): Rect => {
  const xs = [q[0]!, q[2]!, q[4]!, q[6]!];
  const ys = [q[1]!, q[3]!, q[5]!, q[7]!];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

const union = (rs: Rect[]): Rect => [
  Math.min(...rs.map((r) => r[0])),
  Math.min(...rs.map((r) => r[1])),
  Math.max(...rs.map((r) => r[2])),
  Math.max(...rs.map((r) => r[3])),
];

const toRgb = (color: ArrayLike<number>): Color =>
  color.length >= 3
    ? [color[0]!, color[1]!, color[2]!]
    : color.length === 1
      ? [color[0]!, color[0]!, color[0]!]
      : [0, 0, 0];

export function fontInfo(font: mupdf.Font): BlockFont {
  const name = font.getName().replace(/^[A-Z]{6}\+/, '');
  const mono = font.isMono() || /mono|courier|consol|code/i.test(name);
  const namedSans =
    /sans|helvetica|arial|verdana|tahoma|calibri|segoe|inter|roboto|poppins|montserrat|gothic|franklin|futura|arimo|liberationsans|nimbussan|geeza/i.test(
      name,
    );
  const namedSerif =
    /serif|times|georgia|garamond|roman|minion|cambria|tinos|nimbusrom|naskh|book|palatino/i.test(
      name,
    );
  const serif = !mono && !namedSans && (namedSerif || font.isSerif());
  return {
    name,
    family: mono ? 'mono' : serif ? 'serif' : 'sans',
    bold: font.isBold() || /bold|black|heavy|semibold|demi|medi/i.test(name),
    italic: font.isItalic() || /italic|oblique/i.test(name),
  };
}

/** Text the file gives us that is probably not what the reader sees. */
export function looksUnreadable(text: string): boolean {
  const chars = [...text.replace(/\s/g, '')];
  if (chars.length === 0) return false;
  const broken = chars.filter((c) => BROKEN.test(c)).length;
  if (broken / chars.length > 0.2) return true;
  const arabic = chars.filter((c) => ARABIC_ANY.test(c));
  // Word's broken Arabic comes out as isolated presentation forms instead of letters.
  return (
    arabic.length >= 4 &&
    arabic.filter((c) => PRESENTATION_FORM.test(c)).length / arabic.length > 0.5
  );
}

/** Read lines and blocks from a page's structured text. Horizontal lines only. */
export function readPage(page: mupdf.Page): { blocks: RawLine[][]; images: number } {
  const blocks: RawLine[][] = [];
  let images = 0;
  let block: RawLine[] | null = null;
  let line: RawLine | null = null;
  const stext = page.toStructuredText('preserve-whitespace,preserve-images,inhibit-spaces');
  stext.walk({
    onImageBlock() {
      images++;
    },
    beginTextBlock() {
      block = [];
    },
    beginLine(bbox, wmode, dir) {
      // Rotated and vertical text are not editable here.
      line =
        wmode === 0 && Math.abs(dir[1]) < 0.05 && dir[0] > 0
          ? { chars: [], bbox: bbox as Rect }
          : null;
    },
    onChar(c, origin, font, size, quad, color) {
      line?.chars.push({
        c,
        origin: [origin[0], origin[1]],
        rect: quadRect(quad),
        font,
        size,
        color: toRgb(color),
      });
    },
    endLine() {
      if (block && line && line.chars.some((ch) => ch.c.trim())) block.push(logicalOrder(line));
      line = null;
    },
    endTextBlock() {
      if (block?.length) blocks.push(block);
      block = null;
    },
  });
  stext.destroy();
  return { blocks, images };
}

const first = (l: RawLine) => l.chars.find((c) => c.c.trim()) ?? l.chars[0]!;
const allBold = (l: RawLine) => l.chars.every((c) => !c.c.trim() || fontInfo(c.font).bold);

const STRONG_LTR = /[A-Za-z0-9\u00C0-\u024F]/;
const ARABIC_LETTER = /[\u0621-\u064A\u0671-\u06D3\uFB50-\uFDFF\uFE70-\uFEFF]/;
const MARK = /[\u064B-\u065F\u0670]/;

/**
 * Put a right-to-left line in reading order. Producers write Arabic words in
 * different orders (Chrome: each word in reading order, words placed right to
 * left; others: everything left to right on the page). We split the line into
 * words in content order, put the words right to left by position, keep runs
 * of Latin words left to right, and reverse a word whose letters run left to right.
 */
export function logicalOrder(line: RawLine): RawLine {
  if (!line.chars.some((c) => RTL_CHAR.test(c.c))) return line;
  // Clusters: a character plus the following ones drawn at the same origin
  // (marks and ligature parts). Clusters are placed right to left.
  const clusters: { chars: Char[]; x: number; i: number }[] = [];
  line.chars.forEach((c, i) => {
    const last = clusters[clusters.length - 1];
    if (last && c.c.trim() && Math.abs(last.x - c.origin[0]) < 0.01) last.chars.push(c);
    else
      clusters.push({
        chars: [c],
        x: c.rect[2] > c.rect[0] + 0.01 ? (c.rect[0] + c.rect[2]) / 2 : c.origin[0],
        i,
      });
  });
  for (const cl of clusters) {
    // Marks follow their letter.
    cl.chars.sort((a, b) => Number(MARK.test(a.c)) - Number(MARK.test(b.c)));
    // Lam-alef drawn as one glyph but mapped "alef, lam": read lam first.
    for (let k = 0; k + 1 < cl.chars.length; k++) {
      if (ARABIC_LETTER.test(cl.chars[k]!.c) && cl.chars[k + 1]!.c === '\u0644') {
        [cl.chars[k], cl.chars[k + 1]] = [cl.chars[k + 1]!, cl.chars[k]!];
      }
    }
  }
  clusters.sort((a, b) => b.x - a.x || a.i - b.i);
  const flat = clusters.flatMap((c) => c.chars);
  // Ligatures with lam (lam-alef, lam-meem) mapped as "x, lam" with x at no width: lam comes first.
  for (let k = 1; k + 1 < flat.length; k++) {
    const [a, b, c] = [flat[k - 1]!, flat[k]!, flat[k + 1]!];
    if (
      ARABIC_LETTER.test(b.c) &&
      !MARK.test(b.c) &&
      c.c === '\u0644' &&
      b.rect[2] - b.rect[0] < 0.01 &&
      Math.abs(a.origin[0] - b.origin[0]) < 0.01
    ) {
      flat[k] = c;
      flat[k + 1] = b;
    }
  }
  // Runs of Latin letters and digits read left to right.
  const out: Char[] = [];
  let run: Char[] = [];
  const flush = () => {
    let tail = 0;
    while (tail < run.length && !STRONG_LTR.test(run[run.length - 1 - tail]!.c)) tail++;
    out.push(...run.slice(0, run.length - tail).reverse(), ...run.slice(run.length - tail));
    run = [];
  };
  for (const c of flat) {
    if (STRONG_LTR.test(c.c) || (run.length > 0 && !RTL_CHAR.test(c.c))) run.push(c);
    else {
      flush();
      out.push(c);
    }
  }
  flush();
  return { ...line, chars: out };
}

const lineText = (l: RawLine) =>
  l.chars
    .map((c) => c.c)
    .join('')
    .trim();

/** Split one MuPDF block into paragraphs. */
export function paragraphs(lines: RawLine[]): RawLine[][] {
  const out: RawLine[][] = [];
  let cur: RawLine[] = [];
  let gap = 0;
  for (const l of lines) {
    const prev = cur[cur.length - 1];
    if (prev) {
      const a = first(prev);
      const b = first(l);
      const d = b.origin[1] - a.origin[1];
      const sizeChange = Math.abs(a.size - b.size) / Math.max(a.size, b.size) > 0.15;
      // A bold heading line is not part of the regular paragraph under it.
      const styleChange = allBold(prev) && !allBold(l);
      const overlap = Math.min(prev.bbox[2], l.bbox[2]) - Math.max(prev.bbox[0], l.bbox[0]);
      const tooFar = d <= 0 || d > Math.max(a.size, b.size) * 2 || (gap > 0 && d > gap * 1.4);
      // A first-line indent starts a new paragraph (left-to-right text).
      const indent =
        !RTL_CHAR.test(lineText(l)) &&
        b.rect[0] - a.rect[0] > a.size * 0.8 &&
        b.rect[0] - Math.min(...cur.map((x) => first(x).rect[0])) > a.size * 0.8;
      if (sizeChange || styleChange || overlap <= 0 || tooFar || indent) {
        out.push(cur);
        cur = [];
        gap = 0;
      } else gap = gap || d;
    }
    cur.push(l);
  }
  if (cur.length) out.push(cur);
  return out;
}

function guessAlign(lines: RawLine[], rtl: boolean, pageWidth: number): TextBlock['align'] {
  const lefts = lines.map((l) => l.bbox[0]);
  const rights = lines.map((l) => l.bbox[2]);
  const centres = lines.map((l) => (l.bbox[0] + l.bbox[2]) / 2);
  const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
  if (lines.length > 1) {
    // The last line of a paragraph is usually short, so judge by the others too.
    // Alignment is logical: "start" is the left edge for English, the right edge for Arabic.
    const left = spread(lefts) < 2;
    const right = spread(rights) < 2;
    if (left && right) return 'start';
    if (left) return rtl ? 'end' : 'start';
    if (right) return rtl ? 'start' : 'end';
    if (spread(centres) < 3) return 'center';
    return rtl ? 'end' : 'start';
  }
  const width = rights[0]! - lefts[0]!;
  if (Math.abs(centres[0]! - pageWidth / 2) < 4 && width < pageWidth * 0.8) return 'center';
  return 'start';
}

/** Editable text blocks of a page. */
export function pageText(page: mupdf.Page, pageIndex: number): PageText {
  const [px0, , px1] = page.getBounds();
  const { blocks: raw, images } = readPage(page);
  const blocks: TextBlock[] = [];
  // Paragraphs can span MuPDF blocks (justified text often comes one line per block),
  // so split the lines of the whole page; column and cell breaks still split.
  for (const block of [raw.flat()]) {
    for (const para of paragraphs(block)) {
      const f = first(para[0]!);
      const text = para.map(lineText).join('\n');
      const rtl = RTL_CHAR.test(text);
      const baselines = para.map((l) => first(l).origin[1]);
      const lineHeight =
        para.length > 1
          ? (baselines[baselines.length - 1]! - baselines[0]!) / (para.length - 1) / f.size
          : 1.2;
      const quads = para.map((l) => {
        const r = union(l.chars.filter((c) => c.c.trim()).map((c) => c.rect));
        return [r[0], r[1], r[2], r[1], r[0], r[3], r[2], r[3]] as Quad;
      });
      blocks.push({
        id: `${pageIndex}:${blocks.length}`,
        text,
        bbox: union(quads.map(quadRect)),
        lines: para.map((l, i) => ({
          text: lineText(l),
          bbox: quadRect(quads[i]!),
          baseline: baselines[i]!,
        })),
        quads,
        font: fontInfo(f.font),
        size: Math.round(f.size * 100) / 100,
        color: f.color,
        lineHeight: Math.round(lineHeight * 1000) / 1000,
        align: guessAlign(para, rtl, px1 - px0),
        rtl,
        unreadable: looksUnreadable(text),
      });
    }
  }
  return { blocks, scanned: blocks.length === 0 && images > 0 };
}

/** Would `text` have to be drawn with a fallback font instead of the block's own font? */
export function needsFallback(
  page: mupdf.Page,
  quads: Quad[],
  text: string,
  fontName?: string,
): boolean {
  const named = fontName?.replace(/^[A-Z]{6}\+/, '');
  if (ARABIC_ANY.test(text)) return true;
  const rects = quads.map(quadRect);
  let font: mupdf.Font | null = null;
  const stext = page.toStructuredText('preserve-whitespace');
  stext.walk({
    onChar(c, _o, f, _s, quad) {
      if (!c.trim()) return;
      if (font && (!named || (font as mupdf.Font).getName().replace(/^[A-Z]{6}\+/, '') === named))
        return;
      const r = quadRect(quad);
      const cx = (r[0] + r[2]) / 2;
      const cy = (r[1] + r[3]) / 2;
      if (rects.some(([x0, y0, x1, y1]) => cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1)) font = f;
    },
  });
  stext.destroy();
  const file = named ? embeddedFontFile(page, named, text) : null;
  if (file?.covered) {
    for (const ch of text) {
      if (ch === '\n' || ch === ' ') continue;
      if (!file.covered.has(ch.codePointAt(0)!)) return true;
    }
    return false;
  }
  if (!font) return true;
  for (const ch of text) {
    if (ch === '\n' || ch === ' ') continue;
    try {
      const gid = (font as mupdf.Font).encodeCharacter(ch);
      if (gid <= 0) return true;
      // Subsets can keep unused glyph slots empty, with no width.
      if ((font as mupdf.Font).advanceGlyph(gid) <= 0 && !/\p{M}/u.test(ch)) return true;
    } catch {
      return true;
    }
  }
  return false;
}

export type FontFile = {
  data: Uint8Array;
  format: 'truetype' | 'opentype';
  /** The letters the font really draws, as a CSS unicode-range (absent when unknown). */
  unicodeRange?: string;
  covered?: Set<number>;
};

const stripSubset = (n: string) => n.replace(/^[A-Z]{6}\+/, '');

/** Unicode → glyph id for a Type0 (CID) font, from its ToUnicode map and CIDToGIDMap. */
function cidCmap(font: mupdf.PDFObject): Uint8Array | null {
  try {
    const toUnicode = font.get('ToUnicode');
    const descendants = font.get('DescendantFonts');
    if (!toUnicode.isStream() || !descendants.isArray()) return null;
    const cidFont = descendants.get(0);
    const cidToGid = cidFont.get('CIDToGIDMap');
    let gidOf = (cid: number) => cid;
    if (cidToGid.isStream()) {
      const m = cidToGid.readStream().asUint8Array();
      gidOf = (cid) => (cid * 2 + 1 < m.length ? (m[cid * 2]! << 8) | m[cid * 2 + 1]! : 0);
    }
    const map = new Map<number, number>();
    for (const [cid, text] of parseToUnicode(toUnicode.readStream().asString())) {
      const cps = [...text];
      if (cps.length !== 1) continue;
      const gid = gidOf(cid);
      const cp = cps[0]!.codePointAt(0)!;
      if (gid > 0 && !map.has(cp)) map.set(cp, gid);
    }
    return map.size ? buildCmap(map) : null;
  } catch {
    return null;
  }
}

/**
 * The embedded font file of the font called `name` on a page (searched in the page
 * resources and its form XObjects), when a browser can load it: TrueType (FontFile2)
 * or OpenType (FontFile3/OpenType). Bare CFF and Type 1 fonts return null.
 */
export function embeddedFontFile(
  page: mupdf.Page,
  name: string,
  /** Text the font should draw: among fonts of the same name, the one covering most of it wins. */
  text = '',
): FontFile | null {
  if (!(page instanceof mupdf.PDFPage)) return null;
  const want = stripSubset(name);
  const seen = new Set<string>();
  const fromFont = (font: mupdf.PDFObject): FontFile | null => {
    let desc = font.get('FontDescriptor');
    if (desc.isNull()) {
      const descendants = font.get('DescendantFonts');
      if (!descendants.isArray() || descendants.length < 1) return null;
      desc = descendants.get(0).get('FontDescriptor');
    }
    if (!desc.isDictionary()) return null;
    const ff2 = desc.get('FontFile2');
    if (ff2.isStream()) {
      const raw = ff2.readStream().asUint8Array().slice();
      // Word often embeds CID fonts with no Unicode map: build one from the PDF's own
      // ToUnicode map, so browsers and our layout can find letters in it.
      const extra: Record<string, Uint8Array> = {};
      const cmap = hasTable(raw, 'cmap') ? null : cidCmap(font);
      if (cmap) extra.cmap = cmap;
      // Browsers also refuse fonts without a 'post' table, which Word leaves out.
      if (!hasTable(raw, 'post')) extra.post = minimalPost();
      return { data: repackSfnt(raw, extra), format: 'truetype' };
    }
    const ff3 = desc.get('FontFile3');
    if (ff3.isStream() && ff3.get('Subtype').isName() && ff3.get('Subtype').asName() === 'OpenType')
      return { data: repackSfnt(ff3.readStream().asUint8Array().slice()), format: 'opentype' };
    return null;
  };
  const search = (res: mupdf.PDFObject, depth: number): FontFile | null => {
    if (!res.isDictionary() || depth > 4) return null;
    let found: FontFile | null = null;
    const fonts = res.get('Font');
    if (fonts.isDictionary()) {
      fonts.forEach((f) => {
        if (!f.isDictionary()) return;
        const base = f.get('BaseFont');
        // MuPDF cuts long font names, so a long name may be only the start of BaseFont.
        const got = base.isName() ? stripSubset(base.asName()) : '';
        // Two fonts can share a name (Word embeds Calibri twice, a small CID subset and a
        // larger simple one): keep the one that can draw the most letters.
        if (got === want || (want.length >= 20 && got.startsWith(want))) {
          const file = fromFont(f) as FontFile | null;
          if (!file) return;
          file.covered = coverage(file.data) ?? undefined;
          const wanted = [...new Set(text)].map((c) => c.codePointAt(0)!);
          const size = (x: FontFile | null) => {
            if (!x) return 0;
            if (!x.covered) return hasCmap(x.data) ? 1 : 0;
            const hits = wanted.filter((c) => x.covered!.has(c)).length;
            return hits * 100000 + x.covered.size;
          };
          if (!found || size(file) > size(found)) found = file;
        }
      });
    }
    if (found) return found;
    const xobjects = res.get('XObject');
    if (xobjects.isDictionary()) {
      xobjects.forEach((x) => {
        if (found || !x.isStream()) return;
        const key = x.isIndirect() ? String(x.asIndirect()) : '';
        if (key && seen.has(key)) return;
        if (key) seen.add(key);
        if (x.get('Subtype').isName() && x.get('Subtype').asName() === 'Form')
          found = search(x.get('Resources'), depth + 1);
      });
    }
    return found;
  };
  const file = search(page.getObject().getInheritable('Resources'), 0) as FontFile | null;
  if (file?.covered) file.unicodeRange = unicodeRange(file.covered);
  return file;
}

/**
 * Rewrite a TrueType/OpenType file with every table on a 4-byte boundary and fresh
 * checksums. Fonts embedded by Word often have misaligned tables, which browsers refuse.
 */
function hasCmap(data: Uint8Array): boolean {
  const count = (data[4]! << 8) | data[5]!;
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    if (String.fromCharCode(...data.subarray(at, at + 4)) === 'cmap') return true;
  }
  return false;
}

export function repackSfnt(data: Uint8Array, extra?: Record<string, Uint8Array>): Uint8Array {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = v.getUint16(4);
  if (12 + count * 16 > data.length) return data;
  const tables: { tag: number; bytes: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const offset = v.getUint32(at + 8);
    const length = v.getUint32(at + 12);
    if (offset + length > data.length) return data;
    tables.push({ tag: v.getUint32(at), bytes: data.subarray(offset, offset + length) });
  }
  for (const [tag, bytes] of Object.entries(extra ?? {})) {
    const code = [...tag].reduce((n, ch) => (n << 8) | ch.charCodeAt(0), 0) >>> 0;
    const at = tables.findIndex((t) => t.tag === code);
    if (at >= 0) tables.splice(at, 1);
    tables.push({ tag: code, bytes });
  }
  tables.sort((a, b) => a.tag - b.tag);
  const pad = (n: number) => (n + 3) & ~3;
  const headerSize = 12 + tables.length * 16;
  const total = tables.reduce((n, t) => n + pad(t.bytes.length), headerSize);
  const out = new Uint8Array(total);
  const w = new DataView(out.buffer);
  out.set(data.subarray(0, 4));
  let range = 1;
  while (range * 2 <= tables.length) range *= 2;
  w.setUint16(4, tables.length);
  w.setUint16(6, range * 16);
  w.setUint16(8, Math.log2(range));
  w.setUint16(10, tables.length * 16 - range * 16);
  const sum = (bytes: Uint8Array) => {
    let s = 0;
    const padded = new Uint8Array(pad(bytes.length));
    padded.set(bytes);
    const d = new DataView(padded.buffer);
    for (let i = 0; i < padded.length; i += 4) s = (s + d.getUint32(i)) >>> 0;
    return s;
  };
  let offset = headerSize;
  tables.forEach((t, i) => {
    const at = 12 + i * 16;
    const bytes = t.tag === 0x68656164 /* head */ ? t.bytes.slice() : t.bytes;
    if (t.tag === 0x68656164 && bytes.length >= 12) new DataView(bytes.buffer).setUint32(8, 0);
    w.setUint32(at, t.tag);
    w.setUint32(at + 4, sum(bytes));
    w.setUint32(at + 8, offset);
    w.setUint32(at + 12, bytes.length);
    out.set(bytes, offset);
    offset += pad(bytes.length);
  });
  return out;
}
