import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import { OP_TYPES, PdfOpsError, apply, inspectPdf, renderPage } from '../src';
import { corpusFile, findQuads, makePdf, run } from './helpers';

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
