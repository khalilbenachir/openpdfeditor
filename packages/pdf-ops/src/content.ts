/**
 * Low-level helpers that add resources and content streams to a PDF page.
 * New content is appended after the original, which is wrapped in q/Q so a
 * graphics state it leaves behind cannot shift what we draw.
 */
import * as mupdf from 'mupdf';
import type { Point, Quad, Rect } from './schema';

// ---------- geometry ----------

export function invert([a, b, c, d, e, f]: mupdf.Matrix): mupdf.Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function transformPoint([x, y]: Point, [a, b, c, d, e, f]: mupdf.Matrix): Point {
  return [x * a + y * c + e, x * b + y * d + f];
}

/** Matrix from page space (what the user sees) to PDF user space. */
export function pageToPdf(page: mupdf.PDFPage): mupdf.Matrix {
  return invert(page.getTransform());
}

export function quadBounds(q: Quad): Rect {
  const xs = [q[0], q[2], q[4], q[6]];
  const ys = [q[1], q[3], q[5], q[7]];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function unionRects(rects: Rect[]): Rect {
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
}

export function rectToQuad([x0, y0, x1, y1]: Rect): Quad {
  return [x0, y0, x1, y0, x0, y1, x1, y1];
}

/** Shrink a quad towards its horizontal centre line by `fraction` of its height on each side. */
export function insetQuadVertically(q: Quad, fraction: number): Quad {
  const [x0, y0, x1, y1] = quadBounds(q);
  const d = (y1 - y0) * fraction;
  return rectToQuad([x0, y0 + d, x1, y1 - d]);
}

export function pointInRect([x, y]: Point, [x0, y0, x1, y1]: Rect): boolean {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

const fmt = (n: number) => (Math.abs(n) < 1e-6 ? '0' : Number(n.toFixed(4)).toString());
export const nums = (...v: number[]) => v.map(fmt).join(' ');

// ---------- resources ----------

function dict(parent: mupdf.PDFObject, key: string, doc: mupdf.PDFDocument): mupdf.PDFObject {
  let d = parent.get(key);
  if (d.isNull()) {
    d = doc.newDictionary();
    parent.put(key, d);
  }
  return d;
}

/**
 * Per-page writer. Collects content for one page during one apply() run and
 * writes it once at the end, so the original content is wrapped only once.
 */
export class PageWriter {
  private ops: string[] = [];
  private names = new Map<string, string>();
  readonly toPdf: mupdf.Matrix;

  constructor(
    readonly doc: mupdf.PDFDocument,
    readonly page: mupdf.PDFPage,
  ) {
    this.toPdf = pageToPdf(page);
  }

  private resources(): mupdf.PDFObject {
    const pageObj = this.page.getObject();
    let res = pageObj.get('Resources');
    if (res.isNull()) {
      // Inherited resources: copy them onto the page so we can add to them safely.
      const inherited = pageObj.getInheritable('Resources');
      res = this.doc.newDictionary();
      if (!inherited.isNull()) inherited.forEach((v, k) => res.put(k, v));
      pageObj.put('Resources', res);
    }
    return res;
  }

  /** Add an indirect object (font, image) to a resource category; returns its name. */
  resource(category: 'Font' | 'XObject' | 'ExtGState', obj: mupdf.PDFObject, key: string): string {
    const cacheKey = `${category}:${key}`;
    const known = this.names.get(cacheKey);
    if (known) return known;
    const d = dict(this.resources(), category, this.doc);
    let i = 1;
    while (!d.get(`OPE${i}`).isNull()) i++;
    const name = `OPE${i}`;
    d.put(name, obj);
    this.names.set(cacheKey, name);
    return name;
  }

  /** Graphics state with fill and stroke opacity. */
  opacityState(alpha: number): string | null {
    if (alpha >= 1) return null;
    const gs = this.doc.newDictionary();
    gs.put('ca', alpha);
    gs.put('CA', alpha);
    return this.resource('ExtGState', this.doc.addObject(gs), `alpha:${alpha}`);
  }

  push(content: string) {
    this.ops.push(content);
  }

  /** Write the collected content into the page. */
  flush() {
    if (this.ops.length === 0) return;
    const pageObj = this.page.getObject();
    const before = this.doc.addStream('q\n', {});
    const after = this.doc.addStream('Q\n' + this.ops.join('\n') + '\n', {});
    const contents = pageObj.get('Contents');
    const array = this.doc.newArray();
    array.push(before);
    if (contents.isArray()) contents.forEach((c) => array.push(c));
    else if (!contents.isNull()) array.push(contents);
    array.push(after);
    pageObj.put('Contents', array);
    this.ops = [];
  }
}

/** UTF-16BE hex string with BOM, for ActualText. */
export function utf16Hex(text: string): string {
  let out = 'FEFF';
  for (let i = 0; i < text.length; i++) out += text.charCodeAt(i).toString(16).padStart(4, '0');
  return out.toUpperCase();
}
