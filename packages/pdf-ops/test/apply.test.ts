import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import { OP_TYPES, PdfOpsError, apply, inspectPdf, renderPage } from '../src';
import { corpusFile, findQuads, makeImagePdf, makePdf, run, solidPng } from './helpers';
import { pageImages } from '../src/images';

const tested = new Set<string>();
const covers = (type: string) => tested.add(type);

/** A tiny red PNG made by MuPDF. */
function redPng(): Uint8Array {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 4, 4], false);
  pix.clear(255);
  const samples = pix.getPixels();
  for (let i = 0; i < samples.length; i += 3) {
    samples[i + 1] = 0;
    samples[i + 2] = 0;
  }
  return pix.asPNG().slice();
}

/** Average RGB of a rectangle of the rendered page (page space, 72 dpi). */
function colourAt(
  pdf: Uint8Array,
  page: number,
  [x0, y0, x1, y1]: [number, number, number, number],
) {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  const pix = doc
    .loadPage(page)
    .toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
  const w = pix.getWidth();
  const px = pix.getPixels();
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.round(y0); y < Math.round(y1); y++) {
    for (let x = Math.round(x0); x < Math.round(x1); x++) {
      for (let c = 0; c < 3; c++) sum[c]! += px[(y * w + x) * 3 + c]!;
      n++;
    }
  }
  return sum.map((v) => Math.round(v / n));
}

describe('addText', () => {
  it('adds Latin text that can be extracted', async () => {
    covers('addText');
    const { info, reports } = await run(makePdf(), [
      { type: 'addText', page: 0, at: [72, 200], text: 'Added by a test', size: 14 },
    ]);
    expect(info.pages[0]!.text).toContain('Added by a test');
    expect(reports[0]!.fontsUsed).toEqual(['LiberationSans-Regular.ttf']);
  });

  it('adds shaped Arabic text that can be extracted in logical order', async () => {
    const text = 'مرحبا بالعالم';
    const { info, reports } = await run(makePdf(), [
      { type: 'addText', page: 0, at: [500, 200], text, size: 16 },
    ]);
    expect(reports[0]!.fontsUsed).toContain('NotoNaskhArabic-Regular.ttf');
    expect(info.pages[0]!.text).toContain(text);
  });

  it('uses bold and serif fallbacks when asked', async () => {
    const { reports } = await run(makePdf(), [
      {
        type: 'addText',
        page: 0,
        at: [72, 200],
        text: 'Bold serif',
        size: 12,
        font: { family: 'Times New Roman', weight: 700 },
      },
    ]);
    expect(reports[0]!.fontsUsed).toEqual(['LiberationSerif-Bold.ttf']);
  });

  it('writes multi-line text with line breaks', async () => {
    const { info } = await run(makePdf(), [
      { type: 'addText', page: 0, at: [72, 300], text: 'Line one\nLine two', size: 12 },
    ]);
    expect(info.pages[0]!.text).toMatch(/Line one\nLine two/);
  });
});

describe('replaceText', () => {
  it('removes the old text and draws the new text', async () => {
    covers('replaceText');
    const pdf = makePdf();
    const { info, reports } = await run(pdf, [
      {
        type: 'replaceText',
        page: 0,
        quads: findQuads(pdf, 0, 'Hello world'),
        text: 'Goodbye moon',
        size: 12,
        font: { source: 'embedded' },
      },
    ]);
    expect(info.pages[0]!.text).not.toContain('Hello world');
    expect(info.pages[0]!.text).toContain('Goodbye moon');
    expect(info.pages[0]!.text).toContain('Second line of text');
    expect(reports[0]!.warnings).toEqual([]);
  });

  it('shrinks text that does not fit its box', async () => {
    const pdf = makePdf();
    const { reports } = await run(pdf, [
      {
        type: 'replaceText',
        page: 0,
        quads: findQuads(pdf, 0, 'Hello world'),
        text: 'A much longer replacement sentence',
        size: 12,
      },
    ]);
    expect(reports[0]!.size).toBeLessThan(12);
    expect(reports[0]!.size).toBeGreaterThanOrEqual(6);
  });

  it('keeps the original font when it is embedded and has the letters', async () => {
    const pdf = corpusFile('public/nist-sp800-63b-large.pdf');
    const { reports, info } = await run(pdf, [
      {
        type: 'replaceText',
        page: 0,
        quads: findQuads(pdf, 0, 'withdrawn'),
        text: 'replaced',
        size: 11,
        font: { source: 'embedded' },
      },
    ]);
    expect(reports[0]!.fontReplaced).toBe(false);
    expect(info.pages[0]!.text).toContain('replaced');
  });

  it('reports a replaced font when the embedded font cannot be reused', async () => {
    const pdf = corpusFile('public/invoice-generated.pdf');
    const { reports, info } = await run(pdf, [
      {
        type: 'replaceText',
        page: 0,
        quads: findQuads(pdf, 0, 'Thank you'),
        text: 'Merci beaucoup',
        size: 12,
        font: { source: 'embedded' },
      },
    ]);
    expect(reports[0]!.fontReplaced).toBe(true);
    expect(info.pages[0]!.text).toContain('Merci beaucoup');
    expect(info.pages[0]!.text).not.toContain('Thank you');
  });

  it('centres text when asked', async () => {
    const pdf = makePdf();
    const quads = findQuads(pdf, 0, 'Second line of text');
    const { info } = await run(pdf, [
      { type: 'replaceText', page: 0, quads, text: 'Hi', size: 12, align: 'center' },
    ]);
    const line = info.pages[0]!.lines.find((l) => l.text.includes('Hi'))!;
    const original = [quads[0]![0], quads[quads.length - 1]![2]];
    const mid = (original[0]! + original[1]!) / 2;
    expect(Math.abs((line.bbox[0] + line.bbox[2]) / 2 - mid)).toBeLessThan(2);
  });

  it('replaces Arabic text in a real Arabic file', async () => {
    const pdf = corpusFile('public/wikipedia-ar-rabat.pdf');
    const quads = findQuads(pdf, 0, 'الرباط');
    const { info, reports } = await run(pdf, [
      { type: 'replaceText', page: 0, quads, text: 'مدينة', size: 12 },
    ]);
    // The title is bold, so the bold Arabic fallback is expected.
    expect(reports[0]!.fontsUsed).toEqual(['NotoNaskhArabic-Bold.ttf']);
    expect(info.pages[0]!.text).toContain('مدينة');
  });
});

describe('moveText and deleteText', () => {
  it('moves a line to a new place', async () => {
    covers('moveText');
    const pdf = makePdf();
    const { info } = await run(pdf, [
      {
        type: 'moveText',
        page: 0,
        quads: findQuads(pdf, 0, 'Hello world'),
        text: 'Hello world',
        size: 12,
        to: [300, 400],
      },
    ]);
    const line = info.pages[0]!.lines.find((l) => l.text.includes('Hello world'))!;
    expect(line.bbox[0]).toBeCloseTo(300, 0);
    expect(line.bbox[3]).toBeGreaterThan(395);
  });

  it('deletes text for real (not just hidden)', async () => {
    covers('deleteText');
    const pdf = makePdf();
    const { info } = await run(pdf, [
      { type: 'deleteText', page: 0, quads: findQuads(pdf, 0, 'Hello world') },
    ]);
    expect(info.pages[0]!.text).not.toContain('Hello');
    expect(info.pages[0]!.text).toContain('Second line of text');
  });
});

describe('drawing', () => {
  it('adds an image', async () => {
    covers('addImage');
    const { pdf, info } = await run(
      makePdf(),
      [{ type: 'addImage', page: 0, asset: 'logo', rect: [100, 400, 200, 500] }],
      { logo: redPng() },
    );
    expect(info.pages[0]!.images).toBe(1);
    const [r, g, b] = colourAt(pdf, 0, [120, 420, 180, 480]);
    expect(r).toBeGreaterThan(240);
    expect(g).toBeLessThan(15);
    expect(b).toBeLessThan(15);
  });

  it('fails clearly when an image asset is missing', async () => {
    await expect(
      apply(makePdf(), [{ type: 'addImage', page: 0, asset: 'nope', rect: [0, 0, 10, 10] }]),
    ).rejects.toThrow(PdfOpsError);
  });

  it('draws a filled shape', async () => {
    covers('addPath');
    const { pdf } = await run(makePdf(), [
      {
        type: 'addPath',
        page: 0,
        segments: [
          { op: 'M', to: [300, 300] },
          { op: 'L', to: [400, 300] },
          { op: 'L', to: [400, 400] },
          { op: 'L', to: [300, 400] },
          { op: 'Z' },
        ],
        fill: { color: [0, 0, 1] },
        stroke: { color: [0, 0, 0], width: 2 },
      },
    ]);
    const [r, g, b] = colourAt(pdf, 0, [320, 320, 380, 380]);
    expect([r, g, b]).toEqual([0, 0, 255]);
  });

  it('whites out an area', async () => {
    covers('whiteout');
    const pdf = makePdf();
    const before = colourAt(pdf, 0, [72, 60, 140, 75]);
    const out = await run(pdf, [{ type: 'whiteout', page: 0, rect: [70, 55, 200, 80] }]);
    expect(before[0]).toBeLessThan(250);
    expect(colourAt(out.pdf, 0, [72, 60, 140, 75])).toEqual([255, 255, 255]);
  });

  it('adds highlight, underline and strike-out annotations', async () => {
    covers('markText');
    const pdf = makePdf();
    const quads = findQuads(pdf, 0, 'Hello world');
    const { info } = await run(pdf, [
      { type: 'markText', page: 0, kind: 'highlight', quads },
      { type: 'markText', page: 0, kind: 'underline', quads, color: [0, 0, 1] },
      { type: 'markText', page: 0, kind: 'strikeout', quads, color: [1, 0, 0] },
    ]);
    expect(info.pages[0]!.annotations.map((a) => a.type)).toEqual([
      'Highlight',
      'Underline',
      'StrikeOut',
    ]);
  });
});

describe('pages', () => {
  it('inserts a blank page', async () => {
    covers('insertBlankPage');
    const { info } = await run(makePdf(undefined, 2), [{ type: 'insertBlankPage', at: 1 }]);
    expect(info.pageCount).toBe(3);
    expect(info.pages[1]!.text).toBe('');
    expect(info.pages[2]!.text).toContain('Page 2');
  });

  it('deletes a page', async () => {
    covers('deletePage');
    const { info } = await run(makePdf(undefined, 3), [{ type: 'deletePage', page: 0 }]);
    expect(info.pageCount).toBe(2);
    expect(info.pages[0]!.text).toContain('Page 2');
  });

  it('refuses to delete the only page', async () => {
    await expect(apply(makePdf(), [{ type: 'deletePage', page: 0 }])).rejects.toThrow('only page');
  });

  it('rotates a page', async () => {
    covers('rotatePage');
    const { info } = await run(makePdf(), [
      { type: 'rotatePage', page: 0, angle: 90 },
      { type: 'rotatePage', page: 0, angle: 270 },
      { type: 'rotatePage', page: 0, angle: 90 },
    ]);
    expect(info.pages[0]!.rotation).toBe(90);
    expect(info.pages[0]!.width).toBeCloseTo(842, 0);
  });

  it('moves a page', async () => {
    covers('movePage');
    const { info } = await run(makePdf(undefined, 3), [{ type: 'movePage', from: 2, to: 0 }]);
    expect(info.pages.map((p) => p.text.match(/Page (\d)/)![1])).toEqual(['3', '1', '2']);
  });

  it('draws in the right place on a rotated page', async () => {
    const pdf = (await run(makePdf(), [{ type: 'rotatePage', page: 0, angle: 90 }])).pdf;
    const { info } = await run(pdf, [
      { type: 'addText', page: 0, at: [100, 100], text: 'Sideways', size: 12 },
    ]);
    const line = info.pages[0]!.lines.find((l) => l.text.includes('Sideways'))!;
    expect(line.bbox[0]).toBeCloseTo(100, 0);
    expect(line.bbox[3]).toBeGreaterThan(98);
    expect(line.bbox[3]).toBeLessThan(105);
  });

  it('applies edits after page changes to the right page', async () => {
    const { info } = await run(makePdf(undefined, 3), [
      { type: 'deletePage', page: 0 },
      { type: 'addText', page: 1, at: [72, 300], text: 'On page three', size: 12 },
    ]);
    expect(info.pages[1]!.text).toContain('Page 3');
    expect(info.pages[1]!.text).toContain('On page three');
  });
});

function imagesOf(pdf: Uint8Array) {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf').asPDF()!;
  return pageImages(doc.loadPage(0) as mupdf.PDFPage);
}
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 0));

describe('existing images', () => {
  it('lists the images of a page with their boxes', () => {
    const imgs = imagesOf(makeImagePdf());
    expect(imgs.map((i) => i.kind)).toEqual(['xobject', 'inline', 'xobject', 'xobject']);
    near(imgs[0]!.bbox, [100, 100, 200, 200]);
    near(imgs[1]!.bbox, [300, 100, 350, 150]);
    expect(imgs[1]!.pixels).toEqual([2, 2]);
    expect(imgs.map((i) => i.clipped)).toEqual([false, false, true, false]);
    expect(imgs.map((i) => i.flipped)).toEqual([false, false, false, true]);
  });

  it('moves and resizes an image in place, under what was drawn over it', async () => {
    covers('editImage');
    const pdf = makeImagePdf();
    const { pdf: out, reports } = await run(pdf, [
      {
        type: 'editImage',
        page: 0,
        image: 0,
        bbox: [100, 100, 200, 200],
        rect: [110, 110, 230, 230],
      },
    ]);
    expect(reports[0]!.warnings).toEqual([]);
    near(imagesOf(out)[0]!.bbox, [110, 110, 230, 230]);
    expect(colourAt(out, 0, [212, 212, 228, 228])).toEqual([255, 0, 0]);
    // The black bar drawn after the image still covers it.
    expect(colourAt(out, 0, [150, 175, 190, 195])).toEqual([0, 0, 0]);
  });

  it('rotates an image around its centre', async () => {
    const { pdf: out } = await run(makeImagePdf(), [
      { type: 'editImage', page: 0, image: 3, rect: [300, 300, 400, 350], rotate: 90 },
    ]);
    const img = imagesOf(out)[3]!;
    expect(img.rotate).toBeCloseTo(90, 3);
    // 100 × 50 turned a quarter: 50 wide, 100 tall, same centre.
    near(img.bbox, [325, 275, 375, 375]);
  });

  it('moves a cropped image with its frame, on top of the page', async () => {
    const { pdf: out, reports } = await run(makeImagePdf(), [
      { type: 'editImage', page: 0, image: 2, rect: [350, 600, 550, 700] },
    ]);
    expect(reports[0]!.warnings[0]).toMatch(/on top/);
    // The visible (left) half moved with the image; the cropped half stays hidden.
    const [r, g, b] = colourAt(out, 0, [360, 620, 440, 690]);
    expect([r, b]).toEqual([0, 0]);
    expect(g).toBeGreaterThan(150);
    expect(colourAt(out, 0, [500, 620, 540, 690])).toEqual([255, 255, 255]);
    // Gone from the old place.
    expect(colourAt(out, 0, [120, 320, 180, 380])).toEqual([255, 255, 255]);
  });

  it('keeps a mirrored image mirrored when it moves', async () => {
    const { pdf: out } = await run(makeImagePdf(), [
      { type: 'editImage', page: 0, image: 3, rect: [300, 500, 400, 550] },
    ]);
    const img = imagesOf(out)[3]!;
    expect(img.flipped).toBe(true);
    near(img.bbox, [300, 500, 400, 550]);
  });

  it('moves an inline image', async () => {
    const { pdf: out } = await run(makeImagePdf(), [
      { type: 'editImage', page: 0, image: 1, rect: [400, 100, 450, 150] },
    ]);
    expect(colourAt(out, 0, [410, 110, 440, 140])).toEqual([0, 0, 255]);
    expect(colourAt(out, 0, [310, 110, 340, 140])).toEqual([255, 255, 255]);
  });

  it('replaces an image with another picture', async () => {
    const { pdf: out } = await run(
      makeImagePdf(),
      [{ type: 'editImage', page: 0, image: 0, rect: [100, 100, 200, 200], asset: 'new' }],
      { new: solidPng([0, 0, 255]) },
    );
    expect(imagesOf(out)).toHaveLength(4);
    expect(colourAt(out, 0, [110, 110, 190, 160])).toEqual([0, 0, 255]);
  });

  it('deletes images for real', async () => {
    covers('deleteImage');
    const { pdf: out, info } = await run(makeImagePdf(), [
      { type: 'deleteImage', page: 0, image: 3 },
      { type: 'deleteImage', page: 0, image: 1 },
    ]);
    expect(imagesOf(out)).toHaveLength(2);
    expect(colourAt(out, 0, [310, 110, 340, 140])).toEqual([255, 255, 255]);
    expect(colourAt(out, 0, [310, 310, 390, 340])).toEqual([255, 255, 255]);
    expect(info.pages[0]!.text).toContain('Images page');
  });

  it('finds the image by its box when the index has shifted', async () => {
    const { pdf: out } = await run(makeImagePdf(), [
      { type: 'deleteImage', page: 0, image: 0, bbox: [100, 100, 200, 200] },
      { type: 'deleteImage', page: 0, image: 1, bbox: [100, 300, 300, 400] },
    ]);
    expect(imagesOf(out).map((i) => Math.round(i.bbox[0]))).toEqual([300, 300]);
    expect(inspectPdf(out, { imageBoxes: true }).pages[0]!.imageBoxes).toHaveLength(2);
  });

  it('fails clearly when the image is not there', async () => {
    await expect(
      apply(makeImagePdf(), [{ type: 'deleteImage', page: 0, image: 9, bbox: [0, 0, 5, 5] }]),
    ).rejects.toThrow('Image 9 not found');
  });
});

describe('forms and notes', () => {
  const W9 = 'public/irs-w9-form.pdf';

  it('fills text fields and check boxes', async () => {
    covers('fillField');
    const pdf = corpusFile(W9);
    const fields = inspectPdf(pdf).fields;
    const text = fields.find((f) => f.type === 'text')!;
    const box = fields.find((f) => f.type === 'checkbox')!;
    const { info } = await run(pdf, [
      { type: 'fillField', name: text.name, value: 'Ada Lovelace' },
      { type: 'fillField', name: box.name, value: true },
    ]);
    expect(info.fields.find((f) => f.name === text.name)!.value).toBe('Ada Lovelace');
    expect(info.fields.find((f) => f.name === box.name)!.value).not.toBe('Off');
    // Unchecking works too.
    const again = await run(
      (await run(pdf, [{ type: 'fillField', name: box.name, value: true }])).pdf,
      [{ type: 'fillField', name: box.name, value: false }],
    );
    expect(again.info.fields.find((f) => f.name === box.name)!.value).toBe('Off');
  });

  it('flattens a filled form into page content', async () => {
    covers('flattenForm');
    const pdf = corpusFile(W9);
    const text = inspectPdf(pdf).fields.find((f) => f.type === 'text')!;
    const { info } = await run(pdf, [
      { type: 'fillField', name: text.name, value: 'Flattened value' },
      { type: 'flattenForm' },
    ]);
    expect(info.fields).toEqual([]);
    expect(info.pages[text.page]!.text).toContain('Flattened value');
  });

  it('fails clearly for an unknown field', async () => {
    await expect(
      apply(makePdf(), [{ type: 'fillField', name: 'nope', value: 'x' }]),
    ).rejects.toThrow('No form field');
  });

  it('adds a sticky note with its comment', async () => {
    covers('addNote');
    const { info } = await run(makePdf(), [
      { type: 'addNote', page: 0, at: [300, 300], text: 'Please check this total', author: 'Ada' },
    ]);
    const note = info.pages[0]!.annotations.find((a) => a.type === 'Text')!;
    expect(note.contents).toBe('Please check this total');
    near(note.rect.slice(0, 2), [300, 300]);
  });
});

describe('apply()', () => {
  it('rejects an invalid edit list', async () => {
    await expect(apply(makePdf(), [{ type: 'addText', page: 0 } as never])).rejects.toThrow(
      'Invalid edit list',
    );
  });

  it('names the failing operation', async () => {
    const err = await apply(makePdf(), [
      { type: 'rotatePage', page: 0, angle: 90 },
      { type: 'deletePage', page: 9 },
    ]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PdfOpsError);
    expect((err as PdfOpsError).opIndex).toBe(1);
  });

  it('does not change the input bytes', async () => {
    const pdf = makePdf();
    const copy = pdf.slice();
    await run(pdf, [{ type: 'deletePage', page: 0 } as never].slice(0, 0));
    await run(pdf, [{ type: 'addText', page: 0, at: [72, 200], text: 'x', size: 12 }]);
    expect(pdf).toEqual(copy);
  });

  it('opens and edits a 492-page file in reasonable time', async () => {
    const start = performance.now();
    const pdf = corpusFile('public/nist-sp800-53r5-large.pdf');
    const { info } = await run(pdf, [
      { type: 'addText', page: 300, at: [72, 72], text: 'Checked', size: 10 },
    ]);
    expect(info.pageCount).toBe(492);
    expect(performance.now() - start).toBeLessThan(20_000);
  });

  it('renders a page to PNG', () => {
    const png = renderPage(makePdf(), 0);
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
    expect(inspectPdf(makePdf()).pages[0]!.text).toContain('Hello world');
  });

  it('has a test for every operation type', () => {
    expect([...tested].sort()).toEqual([...OP_TYPES].sort());
  });
});

describe('addText boxes and handwriting', () => {
  it('aligns lines inside a text box', async () => {
    const { info } = await run(makePdf(), [
      {
        type: 'addText',
        page: 0,
        at: [100, 300],
        width: 300,
        align: 'center',
        text: 'Mid',
        size: 12,
      },
      {
        type: 'addText',
        page: 0,
        at: [100, 400],
        width: 300,
        align: 'end',
        text: 'Right',
        size: 12,
      },
    ]);
    const mid = info.pages[0]!.lines.find((l) => l.text === 'Mid')!;
    const right = info.pages[0]!.lines.find((l) => l.text === 'Right')!;
    expect((mid.bbox[0] + mid.bbox[2]) / 2).toBeCloseTo(250, 0);
    expect(right.bbox[2]).toBeCloseTo(400, 0);
  });

  it('right-aligns RTL text in a box by default', async () => {
    const { info } = await run(makePdf(), [
      { type: 'addText', page: 0, at: [100, 300], width: 300, text: 'مرحبا', size: 14 },
    ]);
    const line = info.pages[0]!.lines.find((l) => l.text.includes('مرحبا'))!;
    expect(line.bbox[2]).toBeCloseTo(400, 0);
  });

  it('writes typed signatures in the handwriting font', async () => {
    const { reports, info } = await run(makePdf(), [
      {
        type: 'addText',
        page: 0,
        at: [100, 500],
        text: 'Khalil B.',
        size: 24,
        font: { family: 'handwriting' },
      },
    ]);
    expect(reports[0]!.fontsUsed).toEqual(['Caveat.ttf']);
    // MuPDF's extractor sometimes inserts a space inside handwriting (joined glyphs); the letters are all there.
    expect(info.pages[0]!.text.replace(/\s/g, '')).toContain('KhalilB.');
  });
});
