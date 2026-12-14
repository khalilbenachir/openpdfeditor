/**
 * Page tools: merge, split, organize, compress, protect, unlock, PDF to JPG and
 * images to PDF. Each takes file bytes and returns new file bytes; nothing is
 * kept between calls. Runs in a browser Web Worker and in Node, like apply().
 */
import * as mupdf from 'mupdf';
import { PdfOpsError } from './apply';
import { decompose, findImageDraws } from './images';

// ---------- opening ----------

/** Open a PDF, unlocking it when a password is given. Throws PdfOpsError with a stable message. */
export function openPdf(bytes: Uint8Array, password?: string): mupdf.PDFDocument {
  let doc: mupdf.PDFDocument | null;
  try {
    doc = mupdf.Document.openDocument(bytes, 'application/pdf').asPDF();
  } catch {
    throw new PdfOpsError('Not a PDF file');
  }
  if (!doc) throw new PdfOpsError('Not a PDF file');
  if (doc.needsPassword()) {
    if (!password) throw new PdfOpsError('This PDF is password protected');
    if (!doc.authenticatePassword(password)) throw new PdfOpsError('Wrong password');
  }
  return doc;
}

const save = (doc: mupdf.PDFDocument, options = 'garbage,compress') =>
  // Copy out of WASM memory: views into it are detached when MuPDF grows its heap.
  doc.saveToBuffer(options).asUint8Array().slice();

/** Page count of a file (for option checks in the UI). */
export function countPages(bytes: Uint8Array, password?: string): number {
  return openPdf(bytes, password).countPages();
}

// ---------- merge ----------

export type PdfInput = { bytes: Uint8Array; password?: string };

/** One PDF with every page of the inputs, in order. Encrypted inputs need their password. */
export function mergePdfs(inputs: PdfInput[]): Uint8Array {
  if (inputs.length === 0) throw new PdfOpsError('No files to merge');
  const out = new mupdf.PDFDocument();
  for (const input of inputs) {
    const src = openPdf(input.bytes, input.password);
    // One graft map per source, so shared fonts and images are copied once.
    const map = out.newGraftMap();
    for (let i = 0; i < src.countPages(); i++) map.graftPage(-1, src, i);
  }
  return save(out);
}

// ---------- split ----------

import { parsePageRanges, type PageRange } from './ranges';

export { parsePageRanges, type PageRange };

/** A new PDF with the given pages (0-based) of the document, in that order. */
function pagesOf(src: mupdf.PDFDocument, pages: number[]): Uint8Array {
  const out = new mupdf.PDFDocument();
  const map = out.newGraftMap();
  for (const p of pages) map.graftPage(-1, src, p);
  return save(out);
}

const range = ([from, to]: PageRange) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export type SplitOptions =
  /** One file per range, or one file with all the ranges when `merge` is true. */
  | { mode: 'ranges'; ranges: PageRange[]; merge?: boolean }
  /** A new file every `every` pages. */
  | { mode: 'every'; every: number }
  /** Files of at most `maxBytes` each (a single page larger than that gets its own file). */
  | { mode: 'size'; maxBytes: number };

export type SplitPart = { pdf: Uint8Array; pages: PageRange };

export function splitPdf(bytes: Uint8Array, options: SplitOptions, password?: string): SplitPart[] {
  const src = openPdf(bytes, password);
  const count = src.countPages();
  switch (options.mode) {
    case 'ranges': {
      for (const [from, to] of options.ranges) {
        if (from < 0 || to < from || to >= count)
          throw new PdfOpsError(`Pages ${from + 1}-${to + 1} are outside 1-${count}`);
      }
      if (options.merge) {
        const pages = options.ranges.flatMap(range);
        return [{ pdf: pagesOf(src, pages), pages: [pages[0]!, pages.at(-1)!] }];
      }
      return options.ranges.map((r) => ({ pdf: pagesOf(src, range(r)), pages: r }));
    }
    case 'every': {
      const n = Math.floor(options.every);
      if (!(n >= 1)) throw new PdfOpsError('Split every 1 page or more');
      const parts: SplitPart[] = [];
      for (let from = 0; from < count; from += n) {
        const r: PageRange = [from, Math.min(count, from + n) - 1];
        parts.push({ pdf: pagesOf(src, range(r)), pages: r });
      }
      return parts;
    }
    case 'size': {
      if (!(options.maxBytes > 0)) throw new PdfOpsError('Give a size above 0');
      const parts: SplitPart[] = [];
      let from = 0;
      while (from < count) {
        // Grow the part one page at a time; keep the last size that fits.
        let to = from;
        let best = pagesOf(src, [from]);
        // Double the step while it fits, then narrow down: far fewer saves than page by page.
        let step = 1;
        while (to < count - 1) {
          const next = Math.min(count - 1, to + step);
          const pdf = pagesOf(src, range([from, next]));
          if (pdf.length > options.maxBytes) {
            if (step === 1) break;
            step = Math.max(1, Math.floor(step / 2));
            continue;
          }
          to = next;
          best = pdf;
          step *= 2;
        }
        parts.push({ pdf: best, pages: [from, to] });
        from = to + 1;
      }
      return parts;
    }
  }
}

// ---------- organize ----------

export type Rotation = 0 | 90 | 180 | 270;
/** One page of the result: a page of the file (0-based) or a blank page, turned clockwise by `rotate`. */
export type OrganizePage =
  { source: number; rotate?: Rotation } | { blank: [number, number]; rotate?: Rotation };

/** Reorder, remove, duplicate and turn pages, and add blank ones. Links, outline and form stay. */
export function organizePdf(
  bytes: Uint8Array,
  pages: OrganizePage[],
  password?: string,
): Uint8Array {
  if (pages.length === 0) throw new PdfOpsError('Keep at least one page');
  const doc = openPdf(bytes, password);
  const count = doc.countPages();
  const sources = pages.filter((p): p is { source: number; rotate?: Rotation } => 'source' in p);
  for (const p of sources) {
    if (p.source < 0 || p.source >= count)
      throw new PdfOpsError(`Page ${p.source + 1} does not exist (the file has ${count} pages)`);
  }
  if (sources.length) doc.rearrangePages(sources.map((p) => p.source));
  else {
    // Only blank pages: keep one page so the tree is never empty, removed below.
    doc.rearrangePages([0]);
  }
  pages.forEach((p, i) => {
    if ('blank' in p) {
      const obj = doc.addPage([0, 0, p.blank[0], p.blank[1]], 0, doc.newDictionary(), '');
      doc.insertPage(i, obj);
    }
  });
  if (!sources.length) doc.deletePage(pages.length);
  pages.forEach((p, i) => {
    if (!p.rotate) return;
    const obj = doc.findPage(i);
    const current = obj.getInheritable('Rotate');
    const now = current.isNull() ? 0 : current.asNumber();
    obj.put('Rotate', (((now + p.rotate) % 360) + 360) % 360);
  });
  return save(doc);
}

// ---------- compress ----------

export type CompressLevel = 'low' | 'recommended' | 'extreme';

const LEVELS: Record<
  Exclude<CompressLevel, 'low'>,
  { ppi: number; quality: number; maxSide: number }
> = {
  recommended: { ppi: 150, quality: 72, maxSide: 2000 },
  extreme: { ppi: 96, quality: 50, maxSide: 1200 },
};

export type CompressResult = {
  pdf: Uint8Array;
  before: number;
  after: number;
  /** Images made smaller. */
  images: number;
};

/** Largest size (in points) each image object is drawn at, by object number. */
function drawnSizes(doc: mupdf.PDFDocument): Map<number, number> {
  const sizes = new Map<number, number>();
  for (let i = 0; i < doc.countPages(); i++) {
    const page = doc.loadPage(i);
    let draws;
    try {
      draws = findImageDraws(page);
    } catch {
      continue;
    }
    const xo = page.getObject().getInheritable('Resources').get('XObject');
    for (const d of draws) {
      if (d.kind !== 'xobject' || !d.name) continue;
      const ref = xo.get(d.name);
      if (!ref.isIndirect()) continue;
      const { width, height } = decompose(d.ctm);
      const num = ref.asIndirect();
      sizes.set(num, Math.max(sizes.get(num) ?? 0, width, height));
    }
  }
  return sizes;
}

const SKIP_FILTERS = new Set(['JBIG2Decode', 'CCITTFaxDecode', 'JPXDecode']);

function filterNames(obj: mupdf.PDFObject): string[] {
  const f = obj.get('Filter');
  if (f.isName()) return [f.asName()];
  if (f.isArray()) {
    const out: string[] = [];
    for (let i = 0; i < f.length; i++) out.push(f.get(i).asName());
    return out;
  }
  return [];
}

/**
 * Make a PDF smaller. Every level removes unused objects and packs the file;
 * "recommended" and "extreme" also scale down large images and save them as JPG.
 * Returns the original bytes when the result would not be smaller.
 */
export function compressPdf(
  bytes: Uint8Array,
  level: CompressLevel,
  password?: string,
): CompressResult {
  const doc = openPdf(bytes, password);
  let images = 0;
  if (level !== 'low') {
    const { ppi, quality, maxSide } = LEVELS[level];
    const sizes = drawnSizes(doc);
    const masks = new Set<number>();
    for (let n = 1; n < doc.countObjects(); n++) {
      const sm = doc.newIndirect(n).get('SMask');
      if (sm.isIndirect()) masks.add(sm.asIndirect());
    }
    for (let n = 1; n < doc.countObjects(); n++) {
      const ref = doc.newIndirect(n);
      if (!ref.isStream() || ref.get('Subtype').asName?.() !== 'Image') continue;
      if (masks.has(n)) continue; // soft masks keep their own size
      if (ref.get('ImageMask').asBoolean?.()) continue;
      if (!ref.get('Mask').isNull() || !ref.get('Decode').isNull()) continue;
      if (ref.get('BitsPerComponent').asNumber() < 8) continue;
      if (filterNames(ref).some((f) => SKIP_FILTERS.has(f))) continue;
      const w = ref.get('Width').asNumber();
      const h = ref.get('Height').asNumber();
      if (w * h < 128 * 128) continue;
      // Target pixel size: what `ppi` needs at the largest drawn size, or a cap when unknown.
      const drawn = sizes.get(n);
      const longest = Math.max(w, h);
      const target = Math.min(maxSide, drawn ? Math.ceil((drawn / 72) * ppi) : maxSide);
      const scale = Math.min(1, target / longest);
      const nw = Math.max(1, Math.round(w * scale));
      const nh = Math.max(1, Math.round(h * scale));
      let pix: mupdf.Pixmap;
      try {
        pix = doc.loadImage(ref).toPixmap();
      } catch {
        continue;
      }
      const gray = pix.getNumberOfComponents() - pix.getAlpha() === 1;
      const cs = gray ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB;
      if (pix.getAlpha() || pix.getColorSpace()?.getName() !== cs.getName())
        pix = pix.convertToColorSpace(cs, false);
      if (scale < 1)
        pix = pix.warp(
          [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
          ],
          nw,
          nh,
        );
      const jpeg = pix.asJPEG(quality).slice();
      const old = ref.readRawStream().asUint8Array().length;
      if (jpeg.length >= old * 0.9) continue;
      ref.writeRawStream(jpeg);
      ref.put('Filter', doc.newName('DCTDecode'));
      ref.delete('DecodeParms');
      ref.put('Width', pix.getWidth());
      ref.put('Height', pix.getHeight());
      ref.put('BitsPerComponent', 8);
      ref.put('ColorSpace', doc.newName(gray ? 'DeviceGray' : 'DeviceRGB'));
      images++;
    }
  }
  const out = save(doc, 'garbage=deduplicate,compress,compress-fonts,objstms=yes');
  const smaller = out.length < bytes.length;
  return {
    pdf: smaller ? out : bytes,
    before: bytes.length,
    after: smaller ? out.length : bytes.length,
    images: smaller ? images : 0,
  };
}

// ---------- protect / unlock ----------

/** MuPDF reads save options as comma-separated text, so a password cannot hold a comma. */
export function checkPassword(password: string): 'empty' | 'comma' | null {
  if (!password) return 'empty';
  if (password.includes(',')) return 'comma';
  return null;
}

/** Encrypt with AES-256. Opening needs `password`; once open, everything is allowed. */
export function protectPdf(bytes: Uint8Array, password: string, current?: string): Uint8Array {
  const problem = checkPassword(password);
  if (problem === 'empty') throw new PdfOpsError('Give a password');
  if (problem === 'comma') throw new PdfOpsError('A password cannot contain a comma');
  const doc = openPdf(bytes, current);
  return save(
    doc,
    `garbage,compress,encrypt=aes-256,user-password=${password},owner-password=${password}`,
  );
}

/** Remove the password and restrictions. `password` is needed when the file asks for one. */
export function unlockPdf(bytes: Uint8Array, password?: string): Uint8Array {
  const doc = openPdf(bytes, password);
  return save(doc, 'garbage,compress,decrypt');
}

/** True when the file is encrypted (with or without an open password). */
export function isEncrypted(bytes: Uint8Array): boolean {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf').asPDF();
  return !!doc && !doc.getTrailer().get('Encrypt').isNull();
}

// ---------- PDF to JPG ----------

export type PdfToJpgOptions =
  | { mode: 'pages'; dpi: number; quality?: number; pages?: number[] }
  | { mode: 'images'; minSide?: number };

export type JpgOut = { jpg: Uint8Array; page: number; width: number; height: number };

/** Each page as a JPG, or every image found in the pages (each image once). */
export function pdfToJpg(bytes: Uint8Array, options: PdfToJpgOptions, password?: string): JpgOut[] {
  const doc = openPdf(bytes, password);
  const count = doc.countPages();
  const out: JpgOut[] = [];
  if (options.mode === 'pages') {
    const scale = options.dpi / 72;
    for (const p of options.pages ?? [...Array(count).keys()]) {
      if (p < 0 || p >= count) throw new PdfOpsError(`Page ${p + 1} does not exist`);
      const pix = doc
        .loadPage(p)
        .toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
      out.push({
        jpg: pix.asJPEG(options.quality ?? 90).slice(),
        page: p,
        width: pix.getWidth(),
        height: pix.getHeight(),
      });
    }
    return out;
  }
  const seen = new Set<number>();
  const minSide = options.minSide ?? 16;
  for (let p = 0; p < count; p++) {
    const page = doc.loadPage(p);
    page.toStructuredText('preserve-images').walk({
      onImageBlock(_bbox, _m, image) {
        const w = image.getWidth();
        const h = image.getHeight();
        if (Math.min(w, h) < minSide) return;
        // Same picture drawn twice (logo on every page): keep it once.
        const key = w * 100003 + h * 7 + image.getNumberOfComponents();
        const pix0 = image.toPixmap();
        const sample = pix0.getPixels();
        let hash = key;
        for (let i = 0; i < sample.length; i += 997) hash = (hash * 31 + sample[i]!) | 0;
        if (seen.has(hash)) return;
        seen.add(hash);
        let pix = pix0;
        const cs = pix.getColorSpace();
        if (pix.getAlpha() || !cs || (!cs.isRGB() && !cs.isGray()))
          pix = pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, false);
        out.push({ jpg: pix.asJPEG(92).slice(), page: p, width: w, height: h });
      },
    });
  }
  return out;
}

// ---------- images to PDF ----------

export type PageSize = 'fit' | 'a4' | 'letter';
export type ImagesToPdfOptions = {
  pageSize?: PageSize;
  orientation?: 'auto' | 'portrait' | 'landscape';
  /** Points of white around the picture (ignored with pageSize "fit"). */
  margin?: number;
};

const SIZES: Record<Exclude<PageSize, 'fit'>, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

/** EXIF orientation of a JPEG (1 when there is none). */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1]!;
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(i + 4, i + 8)) === 'Exif') {
      const t = i + 10; // TIFF header
      const le = bytes[t] === 0x49;
      const u16 = (o: number) =>
        le ? bytes[t + o]! | (bytes[t + o + 1]! << 8) : (bytes[t + o]! << 8) | bytes[t + o + 1]!;
      const u32 = (o: number) => (le ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2));
      const ifd = u32(4);
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (u16(e) === 0x0112) {
          const v = u16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    if (marker === 0xda) break;
    i += 2 + len;
  }
  return 1;
}

/**
 * The unit square → upright picture matrix for an EXIF orientation, inside a
 * box of the upright picture's size [w, h] (PDF user space, y up).
 */
function orientMatrix(o: number, w: number, h: number): mupdf.Matrix {
  switch (o) {
    case 2:
      return [-w, 0, 0, h, w, 0];
    case 3:
      return [-w, 0, 0, -h, w, h];
    case 4:
      return [w, 0, 0, -h, 0, h];
    case 5:
      return [0, -h, -w, 0, w, h];
    case 6:
      return [0, -h, w, 0, 0, h];
    case 7:
      return [0, h, w, 0, 0, 0];
    case 8:
      return [0, h, -w, 0, w, 0];
    default:
      return [w, 0, 0, h, 0, 0];
  }
}

/** One page per picture (JPG, PNG, GIF, BMP, TIFF). JPGs go in unchanged, never re-compressed. */
export function imagesToPdf(images: Uint8Array[], options: ImagesToPdfOptions = {}): Uint8Array {
  if (images.length === 0) throw new PdfOpsError('No images');
  const { pageSize = 'fit', orientation = 'auto' } = options;
  const margin = pageSize === 'fit' ? 0 : Math.max(0, options.margin ?? 0);
  const doc = new mupdf.PDFDocument();
  images.forEach((bytes, index) => {
    let image: mupdf.Image;
    try {
      image = new mupdf.Image(bytes);
    } catch {
      throw new PdfOpsError(`Image ${index + 1} cannot be read`, index);
    }
    const o = jpegOrientation(bytes);
    const turned = o >= 5;
    const px = [image.getWidth(), image.getHeight()];
    const res = [image.getXResolution() || 96, image.getYResolution() || 96];
    // Natural size in points from the image's own resolution.
    let iw = (px[0]! * 72) / res[0]!;
    let ih = (px[1]! * 72) / res[1]!;
    if (turned) [iw, ih] = [ih, iw];
    let pw: number;
    let ph: number;
    if (pageSize === 'fit') {
      // PDF pages can be at most 200 inches wide.
      const k = Math.min(1, 14400 / Math.max(iw, ih));
      [pw, ph] = [iw * k, ih * k];
    } else {
      const [a, b] = SIZES[pageSize];
      const landscape = orientation === 'landscape' || (orientation === 'auto' && iw > ih);
      [pw, ph] = landscape ? [b, a] : [a, b];
    }
    const room = [pw - 2 * margin, ph - 2 * margin];
    const k = Math.min(room[0]! / iw, room[1]! / ih);
    const dw = iw * k;
    const dh = ih * k;
    const x = (pw - dw) / 2;
    const y = (ph - dh) / 2;
    const m = orientMatrix(o, dw, dh);
    const cm = [m[0], m[1], m[2], m[3], m[4] + x, m[5] + y].map((v) => +v.toFixed(4)).join(' ');
    const ref = doc.addImage(image);
    const res2 = doc.addObject({ XObject: { Im0: ref } });
    const page = doc.addPage([0, 0, pw, ph], 0, res2, `q ${cm} cm /Im0 Do Q`);
    doc.insertPage(-1, page);
  });
  return save(doc);
}
