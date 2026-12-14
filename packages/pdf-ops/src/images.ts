/**
 * Images already in a PDF page: find them, and change the page content so an
 * image moves, resizes, rotates, disappears or is swapped for another.
 *
 * MuPDF.js has no content-stream filter, so this file reads the page content
 * itself: a small tokenizer that follows the graphics state (q, Q, cm and
 * clipping paths) and notes where each image is drawn (`/Name Do` for image
 * XObjects, `BI … ID … EI` for inline images). Only images drawn by the page's
 * own content are listed; images inside form XObjects are left alone, because
 * a form can be shared by several pages.
 */
import * as mupdf from 'mupdf';
import { invert, nums } from './content';
import type { Rect } from './schema';

type M = mupdf.Matrix;

/** One image drawing in the page content. */
export type ImageDraw = {
  /** Position among the image drawings of the page content, from 0. */
  index: number;
  kind: 'xobject' | 'inline';
  /** Resource name, for XObjects. */
  name?: string;
  /** Where the drawing is in the (latin1) content string: [start, end). */
  span: [number, number];
  /** Unit square to PDF user space. */
  ctm: M;
  /** Clip in effect, as a box in user space; null when nothing clips. */
  clip: Rect | null;
};

/** An image of a page, as the editor and tests see it (page space). */
export type PageImage = {
  index: number;
  kind: 'xobject' | 'inline';
  /** Bounding box on the page. */
  bbox: Rect;
  /** The image's own box before rotation: centre and size. */
  centre: [number, number];
  width: number;
  height: number;
  /** Degrees clockwise. */
  rotate: number;
  /** Drawn mirrored (upside down or left to right). */
  flipped: boolean;
  /** Pixel size of the image. */
  pixels: [number, number];
  /** Part of the image is hidden by a clipping path. */
  clipped: boolean;
  /** Box of the clip in effect (page space), when there is one. */
  clip: Rect | null;
};

// ---------- content stream as a latin1 string ----------

const latin1 = new TextDecoder('latin1');

export function readContent(page: mupdf.PDFPage): string {
  const contents = page.getObject().get('Contents');
  const parts: string[] = [];
  const read = (o: mupdf.PDFObject) => {
    if (o.isStream()) parts.push(latin1.decode(o.readStream().asUint8Array()));
  };
  if (contents.isArray()) contents.forEach((c) => read(c));
  else if (!contents.isNull()) read(contents);
  return parts.join('\n');
}

export function latin1Bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

export function writeContent(doc: mupdf.PDFDocument, page: mupdf.PDFPage, content: string) {
  page.getObject().put('Contents', doc.addStream(latin1Bytes(content), {}));
}

// ---------- tokenizer ----------

type Token =
  | { t: 'num'; v: number; s: number; e: number }
  | { t: 'name'; v: string; s: number; e: number }
  | { t: 'other'; s: number; e: number }
  | { t: 'op'; v: string; s: number; e: number };

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set('()<>[]{}/%'.split('').map((c) => c.charCodeAt(0)));
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

function* tokens(src: string): Generator<Token> {
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (WS.has(c)) {
      i++;
      continue;
    }
    const s = i;
    if (c === 37 /* % */) {
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
    if (c === 40 /* ( */) {
      let depth = 0;
      for (; i < n; i++) {
        const ch = src[i];
        if (ch === '\\') i++;
        else if (ch === '(') depth++;
        else if (ch === ')' && --depth === 0) break;
      }
      i++;
      yield { t: 'other', s, e: i };
      continue;
    }
    if (c === 60 /* < */) {
      if (src[i + 1] === '<') {
        i += 2;
        yield { t: 'other', s, e: i };
      } else {
        const end = src.indexOf('>', i);
        i = end < 0 ? n : end + 1;
        yield { t: 'other', s, e: i };
      }
      continue;
    }
    if (c === 62 /* > */) {
      i += src[i + 1] === '>' ? 2 : 1;
      yield { t: 'other', s, e: i };
      continue;
    }
    if (c === 91 || c === 93 || c === 123 || c === 125) {
      i++;
      yield { t: 'other', s, e: i };
      continue;
    }
    if (c === 47 /* / */) {
      i++;
      while (i < n && !WS.has(src.charCodeAt(i)) && !DELIM.has(src.charCodeAt(i))) i++;
      yield { t: 'name', v: decodeName(src.slice(s + 1, i)), s, e: i };
      continue;
    }
    while (i < n && !WS.has(src.charCodeAt(i)) && !DELIM.has(src.charCodeAt(i))) i++;
    if (i === s) {
      i++;
      continue;
    }
    const word = src.slice(s, i);
    if (NUMBER.test(word)) yield { t: 'num', v: Number(word), s, e: i };
    else if (word === 'true' || word === 'false' || word === 'null') yield { t: 'other', s, e: i };
    else yield { t: 'op', v: word, s, e: i };
    // Inline image data is binary: skip from "ID" to the matching "EI".
    if (word === 'ID') {
      const start = i + 1;
      const end = findEI(src, start);
      yield { t: 'other', s: start, e: end };
      i = end;
    }
  }
}

function decodeName(raw: string): string {
  return raw.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/** Start of the "EI" that ends inline image data beginning at `from`. */
function findEI(src: string, from: number): number {
  const re = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
  re.lastIndex = from;
  const m = re.exec(src);
  return m ? m.index + 1 : src.length;
}

// ---------- reading the page ----------

const IDENTITY: M = [1, 0, 0, 1, 0, 0];

function transformRect([x0, y0, x1, y1]: Rect, m: M): Rect {
  const corners: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ];
  const pts = corners.map(([x, y]) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]]);
  const xs = pts.map((p) => p[0]!);
  const ys = pts.map((p) => p[1]!);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function intersect(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
}

const PAINT = new Set(['n', 'f', 'F', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*']);

function xobjects(page: mupdf.PDFPage): mupdf.PDFObject {
  return page.getObject().getInheritable('Resources').get('XObject');
}

/** Every image drawing in the page's own content, in drawing order. */
export function findImageDraws(page: mupdf.PDFPage, content = readContent(page)): ImageDraw[] {
  const xo = xobjects(page);
  const draws: ImageDraw[] = [];
  type State = { ctm: M; clip: Rect | null };
  let state: State = { ctm: IDENTITY, clip: null };
  const stack: State[] = [];
  let operands: Token[] = [];
  let path: Rect | null = null;
  let clipPending = false;
  let inline: { start: number } | null = null;
  const addToPath = (r: Rect) => {
    const t = transformRect(r, state.ctm);
    path = path
      ? [
          Math.min(path[0], t[0]),
          Math.min(path[1], t[1]),
          Math.max(path[2], t[2]),
          Math.max(path[3], t[3]),
        ]
      : t;
  };
  const numsOf = (k: number) =>
    operands.slice(-k).every((o) => o.t === 'num')
      ? operands.slice(-k).map((o) => (o as { v: number }).v)
      : null;

  for (const tok of tokens(content)) {
    if (tok.t !== 'op') {
      operands.push(tok);
      continue;
    }
    const op = tok.v;
    switch (op) {
      case 'q':
        stack.push(state);
        state = { ...state };
        break;
      case 'Q':
        state = stack.pop() ?? state;
        break;
      case 'cm': {
        const v = numsOf(6);
        if (v) state = { ...state, ctm: mupdf.Matrix.concat(v as M, state.ctm) };
        break;
      }
      case 're': {
        const v = numsOf(4);
        if (v) addToPath([v[0]!, v[1]!, v[0]! + v[2]!, v[1]! + v[3]!]);
        break;
      }
      case 'm':
      case 'l':
      case 'c':
      case 'v':
      case 'y': {
        const v = operands.filter((o) => o.t === 'num').map((o) => (o as { v: number }).v);
        for (let k = 0; k + 1 < v.length; k += 2) addToPath([v[k]!, v[k + 1]!, v[k]!, v[k + 1]!]);
        break;
      }
      case 'W':
      case 'W*':
        clipPending = true;
        break;
      case 'Do': {
        const name = operands[operands.length - 1];
        if (name?.t === 'name') {
          const obj = xo.isNull() ? xo : xo.get(name.v);
          if (!obj.isNull() && obj.get('Subtype').toString() === '/Image') {
            draws.push({
              index: draws.length,
              kind: 'xobject',
              name: name.v,
              span: [name.s, tok.e],
              ctm: state.ctm,
              clip: state.clip,
            });
          }
        }
        break;
      }
      case 'BI':
        inline = { start: tok.s };
        break;
      case 'EI':
        if (inline) {
          draws.push({
            index: draws.length,
            kind: 'inline',
            span: [inline.start, tok.e],
            ctm: state.ctm,
            clip: state.clip,
          });
          inline = null;
        }
        break;
      default:
        if (PAINT.has(op)) {
          if (clipPending && path) state = { ...state, clip: intersect(state.clip, path) };
          clipPending = false;
          path = null;
        }
    }
    // Inline image dictionaries keep their operands until EI.
    if (!inline || op === 'BI') operands = [];
  }
  return draws;
}

/** Decompose "unit square to page space" into centre, size, rotation and mirroring. */
export function decompose(m: M) {
  const [a, b, c, d] = m;
  const width = Math.hypot(a, b);
  const height = Math.hypot(c, d);
  const rotate = (Math.atan2(b, a) * 180) / Math.PI;
  const centre: [number, number] = [0.5 * a + 0.5 * c + m[4], 0.5 * b + 0.5 * d + m[5]];
  // Upright images go up in user space, so down (negative y) in page space.
  const flipped = a * d - b * c > 0;
  return { width, height, rotate: Math.round(rotate * 1000) / 1000, centre, flipped };
}

function pixelSize(page: mupdf.PDFPage, draw: ImageDraw, content: string): [number, number] {
  if (draw.kind === 'xobject') {
    const obj = xobjects(page).get(draw.name!);
    return [obj.get('Width').asNumber(), obj.get('Height').asNumber()];
  }
  const dict = content.slice(draw.span[0], content.indexOf('ID', draw.span[0]));
  const w = /\/(?:W|Width)\s+(\d+)/.exec(dict);
  const h = /\/(?:H|Height)\s+(\d+)/.exec(dict);
  return [Number(w?.[1] ?? 0), Number(h?.[1] ?? 0)];
}

/** The images drawn by a page, in page space. */
export function pageImages(page: mupdf.PDFPage): PageImage[] {
  const content = readContent(page);
  const toPage = page.getTransform();
  return findImageDraws(page, content).map((d) => {
    const m = mupdf.Matrix.concat(d.ctm, toPage);
    const parts = decompose(m);
    const bbox = transformRect([0, 0, 1, 1], m);
    const clip = d.clip ? transformRect(d.clip, toPage) : null;
    const clipped =
      !!clip &&
      (clip[0] > bbox[0] + 0.5 ||
        clip[1] > bbox[1] + 0.5 ||
        clip[2] < bbox[2] - 0.5 ||
        clip[3] < bbox[3] - 0.5);
    return {
      index: d.index,
      kind: d.kind,
      bbox: bbox.map((v) => Math.round(v * 100) / 100) as Rect,
      ...parts,
      pixels: pixelSize(page, d, content),
      clipped,
      clip: clip ? (clip.map((v) => Math.round(v * 100) / 100) as Rect) : null,
    };
  });
}

/** Find the drawing an operation means: by index, checked against the box the editor saw. */
export function matchDraw(
  page: mupdf.PDFPage,
  draws: ImageDraw[],
  index: number,
  bbox: Rect | undefined,
): ImageDraw | undefined {
  const toPage = page.getTransform();
  const box = (d: ImageDraw) => transformRect([0, 0, 1, 1], mupdf.Matrix.concat(d.ctm, toPage));
  const dist = (d: ImageDraw) => {
    const b = box(d);
    return Math.max(...b.map((v, i) => Math.abs(v - bbox![i]!)));
  };
  const byIndex = draws[index];
  if (!bbox) return byIndex;
  if (byIndex && dist(byIndex) < 1.5) return byIndex;
  const best = [...draws].sort((a, b) => dist(a) - dist(b))[0];
  return best && dist(best) < 1.5 ? best : undefined;
}

/**
 * Unit square to PDF user space for an image whose box (before rotation) is
 * `rect` on the page, turned `rotate` degrees clockwise around its centre.
 */
export function placement(rect: Rect, rotate: number, toPdf: M): M {
  const [x0, y0, x1, y1] = rect;
  const w = x1 - x0;
  const h = y1 - y0;
  let m: M = [w, 0, 0, -h, -w / 2, h / 2];
  m = mupdf.Matrix.concat(m, mupdf.Matrix.rotate(rotate));
  m = mupdf.Matrix.concat(m, mupdf.Matrix.translate((x0 + x1) / 2, (y0 + y1) / 2));
  return mupdf.Matrix.concat(m, toPdf);
}

/**
 * The page-space change that takes an existing drawing to `rect` and `rotate`:
 * the image turned and stretched in its own frame, so a mirrored or skewed image
 * stays so. Its clip moves with it.
 */
export function pageDelta(draw: ImageDraw, rect: Rect, rotate: number, page: mupdf.PDFPage): M {
  const a = mupdf.Matrix.concat(draw.ctm, page.getTransform());
  const old = decompose(a);
  const [x0, y0, x1, y1] = rect;
  const sx = old.width ? (x1 - x0) / old.width : 1;
  const sy = old.height ? (y1 - y0) / old.height : 1;
  let d: M = mupdf.Matrix.translate(-old.centre[0], -old.centre[1]);
  d = mupdf.Matrix.concat(d, mupdf.Matrix.rotate(-old.rotate));
  d = mupdf.Matrix.concat(d, mupdf.Matrix.scale(sx, sy));
  d = mupdf.Matrix.concat(d, mupdf.Matrix.rotate(rotate));
  return mupdf.Matrix.concat(d, mupdf.Matrix.translate((x0 + x1) / 2, (y0 + y1) / 2));
}

/** New "unit square to user space" matrix of a drawing after a page-space change. */
export function movedMatrix(draw: ImageDraw, delta: M, page: mupdf.PDFPage): M {
  const toPage = page.getTransform();
  const a = mupdf.Matrix.concat(draw.ctm, toPage);
  return mupdf.Matrix.concat(mupdf.Matrix.concat(a, delta), invert(toPage));
}

/** The drawing's clip box moved by a page-space change, as a clipping path in user space. */
export function movedClip(draw: ImageDraw, delta: M, page: mupdf.PDFPage): string {
  if (!draw.clip) return '';
  const toPage = page.getTransform();
  const m = mupdf.Matrix.concat(mupdf.Matrix.concat(toPage, delta), invert(toPage));
  const [x0, y0, x1, y1] = draw.clip;
  const pts: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const path = pts
    .map(
      ([x, y], i) =>
        `${nums(x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5])} ${i ? 'l' : 'm'}`,
    )
    .join(' ');
  return `${path} h W n `;
}

/** Does the unit square under `m` stay inside the clip of the drawing? */
export function insideClip(draw: ImageDraw, m: M): boolean {
  if (!draw.clip) return true;
  const b = transformRect([0, 0, 1, 1], m);
  const c = draw.clip;
  return b[0] >= c[0] - 1 && b[1] >= c[1] - 1 && b[2] <= c[2] + 1 && b[3] <= c[3] + 1;
}

/** Content that draws the old drawing with a new matrix, in place. */
export function redrawInPlace(content: string, draw: ImageDraw, m: M, body?: string): string {
  const [s, e] = draw.span;
  const extra = mupdf.Matrix.concat(m, invert(draw.ctm));
  return `${content.slice(0, s)}q ${nums(...extra)} cm ${body ?? content.slice(s, e)} Q${content.slice(e)}`;
}

export function removeDraw(content: string, draw: ImageDraw): string {
  const [s, e] = draw.span;
  return content.slice(0, s) + content.slice(e);
}

/** The images MuPDF itself sees on a page, with their matrices (page space), in drawing order. */
function deviceImages(page: mupdf.PDFPage): { image: mupdf.Image; ctm: M }[] {
  const found: { image: mupdf.Image; ctm: M }[] = [];
  const dev = new mupdf.Device({
    fillImage(image, ctm) {
      found.push({ image, ctm });
    },
    fillImageMask(image, ctm) {
      found.push({ image, ctm });
    },
  });
  page.runPageContents(dev, mupdf.Matrix.identity);
  dev.close();
  return found;
}

/** The MuPDF image object of a drawing (inline images have no PDF object of their own). */
export function drawImage(
  doc: mupdf.PDFDocument,
  page: mupdf.PDFPage,
  draw: ImageDraw,
): mupdf.Image | null {
  if (draw.kind === 'xobject') {
    const ref = xobjects(page).get(draw.name!);
    try {
      return doc.loadImage(ref);
    } catch {
      return null;
    }
  }
  // MuPDF's devices see images with their first row at the top (unit square flipped).
  const want = mupdf.Matrix.concat(
    [1, 0, 0, -1, 0, 1],
    mupdf.Matrix.concat(draw.ctm, page.getTransform()),
  );
  const close = (m: M) => m.every((v, i) => Math.abs(v - want[i]!) < 0.05);
  return deviceImages(page).find((f) => close(f.ctm))?.image ?? null;
}

/** PNG of an image with its soft mask applied, for showing it in the editor. */
export function imagePng(image: mupdf.Image): Uint8Array {
  let pix = image.toPixmap();
  if (pix.getColorSpace() && pix.getColorSpace()!.getName() !== 'DeviceRGB') {
    pix = pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, false);
  }
  const mask = image.getMask();
  if (!mask || image.getImageMask()) return pix.asPNG().slice();
  const alpha = mask.toPixmap();
  const w = pix.getWidth();
  const h = pix.getHeight();
  if (alpha.getWidth() !== w || alpha.getHeight() !== h || pix.getNumberOfComponents() !== 3) {
    return pix.asPNG().slice();
  }
  const out = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], true);
  const src = pix.getPixels();
  const a = alpha.getPixels();
  const dst = out.getPixels();
  const ss = pix.getStride();
  const as = alpha.getStride();
  const ds = out.getStride();
  const an = alpha.getNumberOfComponents();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = a[y * as + x * an]!;
      // Pixmaps with alpha are premultiplied.
      for (let c = 0; c < 3; c++)
        dst[y * ds + x * 4 + c] = Math.round((src[y * ss + x * 3 + c]! * k) / 255);
      dst[y * ds + x * 4 + 3] = k;
    }
  }
  return out.asPNG().slice();
}
