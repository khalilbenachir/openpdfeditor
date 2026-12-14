import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import {
  compressPdf,
  imagesToPdf,
  inspectPdf,
  isEncrypted,
  jpegOrientation,
  mergePdfs,
  organizePdf,
  parsePageRanges,
  pdfToJpg,
  pixelsAt,
  protectPdf,
  splitPdf,
  unlockPdf,
  PdfOpsError,
} from '../src';
import { corpusFile, makePdf } from './helpers';

/** A PDF whose pages say "Page 1", "Page 2"…, to check page order. */
const numbered = (n: number) => makePdf(['Numbered'], n);
const order = (pdf: Uint8Array) =>
  inspectPdf(pdf).pages.map((p) => Number(/Page (\d+)/.exec(p.text)?.[1]));

/** A noisy RGB picture (does not compress well), as a JPEG or as raw pixels. */
function photo(w: number, h: number) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  let seed = 7;
  for (let i = 0; i < px.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const x = (i / 3) % w;
    px[i] = (((x / w) * 200) | 0) + (seed % 56);
  }
  return pix;
}

/** One page with a large flate-compressed photo drawn 300 × 200 points. */
function pdfWithPhoto(w = 2400, h = 1600): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const ref = doc.addImage(new mupdf.Image(photo(w, h)));
  const res = doc.addObject({ XObject: { Im0: ref } });
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, 'q 300 0 0 200 100 500 cm /Im0 Do Q'));
  return doc.saveToBuffer('compress').asUint8Array().slice();
}

/** A JPEG with an EXIF orientation tag added after the SOI marker. */
function withOrientation(jpeg: Uint8Array, o: number): Uint8Array {
  // "Exif\0\0" + little-endian TIFF header + one IFD entry (0x0112, SHORT, 1, o).
  const tiff = [
    0x49,
    0x49,
    0x2a,
    0,
    8,
    0,
    0,
    0,
    1,
    0,
    0x12,
    0x01,
    3,
    0,
    1,
    0,
    0,
    0,
    o,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = body.length + 2;
  const app1 = [0xff, 0xe1, len >> 8, len & 0xff, ...body];
  return new Uint8Array([...jpeg.subarray(0, 2), ...app1, ...jpeg.subarray(2)]);
}

describe('mergePdfs', () => {
  it('puts every page of every file in order', () => {
    const a = numbered(2);
    const b = corpusFile('public/irs-w9-form.pdf');
    const out = mergePdfs([{ bytes: a }, { bytes: b }, { bytes: a }]);
    const info = inspectPdf(out);
    expect(info.pageCount).toBe(2 + 6 + 2);
    expect(order(out).slice(0, 2)).toEqual([1, 2]);
    expect(order(out).slice(8)).toEqual([1, 2]);
    expect(info.pages[2]!.text).toContain('Request for Taxpayer');
  });

  it('opens encrypted files with their password and fails without', () => {
    const locked = corpusFile('public/password-protected.pdf');
    expect(() => mergePdfs([{ bytes: locked }])).toThrow('password protected');
    expect(() => mergePdfs([{ bytes: locked, password: 'nope' }])).toThrow('Wrong password');
    const out = mergePdfs([{ bytes: numbered(1) }, { bytes: locked, password: 'openpdfeditor' }]);
    expect(inspectPdf(out).pageCount).toBe(2);
    expect(inspectPdf(out).encrypted).toBe(false);
  });

  it('rejects files that are not PDFs', () => {
    expect(() => mergePdfs([{ bytes: new TextEncoder().encode('hello') }])).toThrow(PdfOpsError);
  });
});

describe('parsePageRanges', () => {
  it('reads singles, ranges and open ends', () => {
    expect(parsePageRanges('1-3, 5, 8-', 10)).toEqual([
      [0, 2],
      [4, 4],
      [7, 9],
    ]);
    expect(parsePageRanges('-2 4–5', 10)).toEqual([
      [0, 1],
      [3, 4],
    ]);
  });
  it('rejects bad input', () => {
    expect(() => parsePageRanges('', 3)).toThrow('No pages');
    expect(() => parsePageRanges('4', 3)).toThrow('outside');
    expect(() => parsePageRanges('3-1', 3)).toThrow('outside');
    expect(() => parsePageRanges('a', 3)).toThrow('Not a page range');
  });
});

describe('splitPdf', () => {
  const src = numbered(7);

  it('by ranges: one file per range', () => {
    const parts = splitPdf(src, {
      mode: 'ranges',
      ranges: [
        [0, 1],
        [4, 4],
        [5, 6],
      ],
    });
    expect(parts.map((p) => order(p.pdf))).toEqual([[1, 2], [5], [6, 7]]);
    expect(parts.map((p) => p.pages)).toEqual([
      [0, 1],
      [4, 4],
      [5, 6],
    ]);
  });

  it('by ranges merged into one file', () => {
    const [part, ...rest] = splitPdf(src, {
      mode: 'ranges',
      ranges: [
        [5, 6],
        [0, 0],
      ],
      merge: true,
    });
    expect(rest).toEqual([]);
    expect(order(part!.pdf)).toEqual([6, 7, 1]);
  });

  it('every n pages', () => {
    const parts = splitPdf(src, { mode: 'every', every: 3 });
    expect(parts.map((p) => order(p.pdf))).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
  });

  it('by size: every part fits, pages stay in order', () => {
    const big = mergePdfs([
      { bytes: pdfWithPhoto(400, 300) },
      { bytes: pdfWithPhoto(400, 300) },
      { bytes: pdfWithPhoto(400, 300) },
      { bytes: pdfWithPhoto(400, 300) },
    ]);
    const one = splitPdf(big, { mode: 'every', every: 1 })[0]!.pdf.length;
    const parts = splitPdf(big, { mode: 'size', maxBytes: Math.floor(one * 2.5) });
    expect(parts.map((p) => p.pages)).toEqual([
      [0, 1],
      [2, 3],
    ]);
    for (const p of parts) expect(p.pdf.length).toBeLessThanOrEqual(one * 2.5);
    // A limit smaller than one page still gives one page per file.
    expect(splitPdf(big, { mode: 'size', maxBytes: 10 })).toHaveLength(4);
  });

  it('rejects ranges outside the file', () => {
    expect(() => splitPdf(src, { mode: 'ranges', ranges: [[6, 7]] })).toThrow('outside');
  });
});

describe('organizePdf', () => {
  it('reorders, removes, rotates and adds blank pages', () => {
    const out = organizePdf(numbered(4), [
      { source: 3 },
      { source: 0, rotate: 90 },
      { blank: [300, 400] },
      { source: 2, rotate: 180 },
    ]);
    const info = inspectPdf(out);
    expect(info.pageCount).toBe(4);
    expect(info.pages.map((p) => p.rotation)).toEqual([0, 90, 0, 180]);
    expect(info.pages[2]!.text).toBe('');
    expect([info.pages[2]!.width, info.pages[2]!.height]).toEqual([300, 400]);
    expect(order(out)).toEqual([4, 1, NaN, 3]);
  });

  it('adds to the rotation a page already has', () => {
    const rotated = corpusFile('public/gen-rotated-page.pdf');
    const before = inspectPdf(rotated).pages[0]!.rotation;
    const out = organizePdf(rotated, [{ source: 0, rotate: 270 }]);
    expect(inspectPdf(out).pages[0]!.rotation).toBe((before + 270) % 360);
  });

  it('keeps form fields', () => {
    const w9 = corpusFile('public/irs-w9-form.pdf');
    const out = organizePdf(w9, [{ source: 0 }]);
    expect(inspectPdf(out).pageCount).toBe(1);
    expect(inspectPdf(out).fields.length).toBeGreaterThan(5);
  });

  it('can make a file of blank pages only', () => {
    const out = organizePdf(numbered(2), [{ blank: [200, 200] }]);
    expect(inspectPdf(out).pageCount).toBe(1);
    expect(inspectPdf(out).pages[0]!.width).toBe(200);
  });

  it('refuses an empty result', () => {
    expect(() => organizePdf(numbered(2), [])).toThrow('at least one page');
  });
});

describe('compressPdf', () => {
  it('scales big images down and keeps how the page looks', () => {
    const src = pdfWithPhoto();
    const before = inspectPdf(src, { imageBoxes: true });
    const r = compressPdf(src, 'recommended');
    expect(r.images).toBe(1);
    expect(r.after).toBe(r.pdf.length);
    expect(r.after).toBeLessThan(r.before / 4);
    const after = inspectPdf(r.pdf, { imageBoxes: true });
    expect(after.pages[0]!.imageBoxes).toEqual(before.pages[0]!.imageBoxes);
    // 300 points at 150 ppi = 625 pixels wide.
    const img = mupdf.Document.openDocument(r.pdf, 'application/pdf').asPDF()!;
    const xo = img.findPage(0).get('Resources').get('XObject').get('Im0');
    expect(xo.get('Width').asNumber()).toBe(625);
    expect(xo.get('Filter').asName()).toBe('DCTDecode');
    // Colours stay close (the gradient goes from dark at the left to light at the right).
    const pts: [number, number][] = [
      [110, 300],
      [390, 300],
    ];
    const a = pixelsAt(src, 0, pts);
    const b = pixelsAt(r.pdf, 0, pts);
    for (let i = 0; i < 2; i++)
      for (let c = 0; c < 3; c++) expect(Math.abs(a[i]![c]! - b[i]![c]!)).toBeLessThan(40);
  });

  it('extreme is smaller than recommended, low keeps images', () => {
    const src = pdfWithPhoto();
    const rec = compressPdf(src, 'recommended');
    const ext = compressPdf(src, 'extreme');
    expect(ext.after).toBeLessThan(rec.after);
    const low = compressPdf(src, 'low');
    expect(low.images).toBe(0);
    expect(low.after).toBeLessThanOrEqual(low.before);
  });

  it('returns the original when it cannot do better', () => {
    const src = corpusFile('public/gen-base14-unembedded.pdf');
    const r = compressPdf(src, 'extreme');
    expect(r.after).toBeLessThanOrEqual(r.before);
    expect(inspectPdf(r.pdf).pages[0]!.text).toBe(inspectPdf(src).pages[0]!.text);
  });

  it('keeps text and pages of corpus files', () => {
    for (const f of ['public/gen-photo-resume.pdf', 'public/gen-product-catalogue.pdf']) {
      const src = corpusFile(f);
      const r = compressPdf(src, 'extreme');
      const a = inspectPdf(src);
      const b = inspectPdf(r.pdf);
      expect(b.pageCount).toBe(a.pageCount);
      expect(b.pages.map((p) => p.text)).toEqual(a.pages.map((p) => p.text));
      expect(b.pages.map((p) => p.images)).toEqual(a.pages.map((p) => p.images));
    }
  });
});

describe('protectPdf and unlockPdf', () => {
  it('encrypts with a password and unlocks again', () => {
    const src = numbered(2);
    const locked = protectPdf(src, 'secret pass');
    const info = inspectPdf(locked);
    expect(info.encrypted).toBe(true);
    expect(isEncrypted(locked)).toBe(true);
    const doc = mupdf.Document.openDocument(locked, 'application/pdf');
    expect(doc.authenticatePassword('wrong')).toBe(0);
    expect(doc.authenticatePassword('secret pass')).toBeGreaterThan(0);
    expect(() => unlockPdf(locked)).toThrow('password protected');
    expect(() => unlockPdf(locked, 'wrong')).toThrow('Wrong password');
    const open = unlockPdf(locked, 'secret pass');
    expect(isEncrypted(open)).toBe(false);
    expect(order(open)).toEqual([1, 2]);
  });

  it('unlocks the corpus file', () => {
    const open = unlockPdf(corpusFile('public/password-protected.pdf'), 'openpdfeditor');
    expect(inspectPdf(open).encrypted).toBe(false);
    expect(inspectPdf(open).pages[0]!.text).toContain('INVOICE');
  });

  it('refuses empty passwords and commas', () => {
    expect(() => protectPdf(numbered(1), '')).toThrow('Give a password');
    expect(() => protectPdf(numbered(1), 'a,b')).toThrow('comma');
  });
});

describe('pdfToJpg', () => {
  it('turns each page into a JPG at the chosen resolution', () => {
    const src = corpusFile('public/irs-w9-form.pdf');
    const out = pdfToJpg(src, { mode: 'pages', dpi: 100 });
    expect(out).toHaveLength(6);
    expect(out[0]!.jpg.subarray(0, 3)).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));
    // Letter: 612 × 792 points at 100 dpi.
    expect([out[0]!.width, out[0]!.height]).toEqual([850, 1100]);
    const img = new mupdf.Image(out[0]!.jpg);
    expect(img.getWidth()).toBe(850);
    const high = pdfToJpg(src, { mode: 'pages', dpi: 200, pages: [1] });
    expect(high.map((o) => [o.page, o.width])).toEqual([[1, 1700]]);
  });

  it('extracts each picture once', () => {
    const src = corpusFile('public/gen-product-catalogue.pdf');
    const expected = inspectPdf(src).pages.reduce((n, p) => n + p.images, 0);
    const out = pdfToJpg(src, { mode: 'images' });
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(expected);
    for (const o of out) expect(new mupdf.Image(o.jpg).getWidth()).toBe(o.width);
    const twice = mergePdfs([{ bytes: src }, { bytes: src }]);
    expect(pdfToJpg(twice, { mode: 'images' })).toHaveLength(out.length);
  });

  it('finds no pictures in a text-only file', () => {
    expect(pdfToJpg(numbered(1), { mode: 'images' })).toEqual([]);
  });
});

describe('imagesToPdf', () => {
  const jpeg = photo(400, 200).asJPEG(80).slice();
  const png = photo(100, 300).asPNG().slice();

  it('makes one page per image, sized to the image', () => {
    const out = imagesToPdf([jpeg, png]);
    const info = inspectPdf(out);
    expect(info.pageCount).toBe(2);
    expect(info.pages.map((p) => p.images)).toEqual([1, 1]);
    // No resolution in the files: 96 pixels per inch.
    expect([info.pages[0]!.width, info.pages[0]!.height]).toEqual([300, 150]);
    expect([info.pages[1]!.width, info.pages[1]!.height]).toEqual([75, 225]);
  });

  it('keeps the JPG bytes unchanged', () => {
    const out = imagesToPdf([jpeg]);
    const doc = mupdf.Document.openDocument(out, 'application/pdf').asPDF()!;
    const xo = doc.findPage(0).get('Resources').get('XObject').get('Im0');
    expect(xo.get('Filter').asName()).toBe('DCTDecode');
    expect(xo.readRawStream().asUint8Array().length).toBe(jpeg.length);
  });

  it('fits images in A4 and Letter pages, with margins and orientation', () => {
    const a4 = inspectPdf(imagesToPdf([jpeg], { pageSize: 'a4', margin: 20 }), {
      imageBoxes: true,
    });
    // Wide picture: landscape page by default.
    expect([a4.pages[0]!.width, a4.pages[0]!.height].map(Math.round)).toEqual([842, 595]);
    const box = a4.pages[0]!.imageBoxes[0]!;
    expect(box[0]).toBeCloseTo(20, 0);
    expect(box[2]).toBeCloseTo(842 - 20, 0);
    const portrait = inspectPdf(
      imagesToPdf([jpeg], { pageSize: 'letter', orientation: 'portrait' }),
      { imageBoxes: true },
    );
    expect([portrait.pages[0]!.width, portrait.pages[0]!.height]).toEqual([612, 792]);
    const pbox = portrait.pages[0]!.imageBoxes[0]!;
    expect(pbox[0]).toBeCloseTo(0, 0);
    expect(pbox[2]).toBeCloseTo(612, 0);
    expect((pbox[1] + pbox[3]) / 2).toBeCloseTo(396, 0);
  });

  it('turns phone photos upright (EXIF orientation)', () => {
    const turned = withOrientation(jpeg, 6);
    expect(jpegOrientation(turned)).toBe(6);
    expect(jpegOrientation(jpeg)).toBe(1);
    const info = inspectPdf(imagesToPdf([turned]));
    // 400 × 200 pixels stored, shown turned: 150 × 300 points.
    expect([info.pages[0]!.width, info.pages[0]!.height]).toEqual([150, 300]);
    // The dark (left) edge of the stored picture is now at the top.
    const [top, bottom] = pixelsAt(imagesToPdf([turned]), 0, [
      [75, 5],
      [75, 295],
    ]);
    expect(top![0]).toBeLessThan(bottom![0]);
  });

  it('rejects files that are not images', () => {
    expect(() => imagesToPdf([new TextEncoder().encode('nope')])).toThrow('cannot be read');
  });
});
