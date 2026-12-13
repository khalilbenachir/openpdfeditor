import { describe, expect, it } from 'vitest';
import { ViewDocument } from '../src/view';
import { corpusFile, makePdf } from './helpers';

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
});
