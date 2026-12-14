import { describe, expect, it } from 'vitest';
import { ViewDocument } from '../src/view';
import { corpusFile, makeImagePdf, makePdf } from './helpers';

describe('ViewDocument', () => {
  it('lists page sizes and renders a page to RGBA pixels', () => {
    const { result, doc } = ViewDocument.open(makePdf(undefined, 2));
    expect(result).toEqual({
      status: 'ok',
      pageCount: 2,
      sizes: [
        [595, 842],
        [595, 842],
      ],
      title: undefined,
      hasForm: false,
    });
    const { width, height, pixels } = doc!.render(0, 0.5);
    expect([width, height]).toEqual([298, 421]);
    expect(pixels.length).toBe(width * height * 4);
  });

  it('caps very large renders', () => {
    const { doc } = ViewDocument.open(makePdf());
    const { width, height } = doc!.render(0, 20);
    expect(width * height).toBeLessThanOrEqual(16_100_000);
  });

  it('returns text lines with right-to-left flags', () => {
    const { doc } = ViewDocument.open(corpusFile('public/wikipedia-ar-rabat.pdf'));
    const lines = doc!.text(0);
    expect(lines.some((l) => l.rtl && l.text.includes('الرباط'))).toBe(true);
  });

  it('asks for a password and checks it', () => {
    const bytes = corpusFile('public/password-protected.pdf');
    expect(ViewDocument.open(bytes).result.status).toBe('needs-password');
    expect(ViewDocument.open(bytes, 'nope').result.status).toBe('wrong-password');
    expect(ViewDocument.open(bytes, 'openpdfeditor').result.status).toBe('ok');
  });

  it('rejects files that are not PDFs', () => {
    expect(ViewDocument.open(new TextEncoder().encode('hello')).result.status).toBe('not-pdf');
  });

  it('lists images, gives their pixels and renders a page without some of them', () => {
    const { doc } = ViewDocument.open(makeImagePdf());
    expect(doc!.images(0)).toHaveLength(4);
    const png = doc!.imagePng(0, 1)!;
    expect(String.fromCharCode(...png.slice(1, 4))).toBe('PNG');
    // RGBA pixel at 1 pixel per point; the page background is transparent.
    const at = (r: { width: number; pixels: Uint8ClampedArray }, x: number, y: number) => [
      ...r.pixels.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 4),
    ];
    // The middle of the red image [100, 100, 200, 200].
    expect(at(doc!.render(0, 1), 150, 120)).toEqual([255, 0, 0, 255]);
    expect(at(doc!.render(0, 1, [0]), 150, 120)[3]).toBe(0);
    // Other images are still drawn.
    expect(at(doc!.render(0, 1, [0]), 320, 120)).toEqual([0, 0, 255, 255]);
  });

  it('lists the fields of a form', () => {
    const { result, doc } = ViewDocument.open(corpusFile('public/irs-w9-form.pdf'));
    expect(result.status === 'ok' && result.hasForm).toBe(true);
    const fields = doc!.fields(0);
    expect(fields.some((f) => f.type === 'text')).toBe(true);
    const box = fields.find((f) => f.type === 'checkbox')!;
    expect(box.onValue).toBeTruthy();
    expect(box.value).toBe('Off');
  });
});
