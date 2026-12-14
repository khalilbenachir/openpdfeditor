import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import { embeddedFontFile, repackSfnt } from '../src/blocks';
import {
  buildCmap,
  coverage,
  hasTable,
  minimalPost,
  parseToUnicode,
  unicodeRange,
} from '../src/sfnt';
import { corpusFile } from './helpers';

describe('embedded font files', () => {
  it('reads ToUnicode maps', () => {
    const map = parseToUnicode(
      'beginbfchar\n<0003> <0020>\n<0011> <00E9>\nendbfchar\nbeginbfrange\n<0024> <0026> <0041>\n<0030> <0031> [<0061> <0062>]\nendbfrange',
    );
    expect([...map]).toEqual([
      [3, ' '],
      [0x11, 'é'],
      [0x24, 'A'],
      [0x25, 'B'],
      [0x26, 'C'],
      [0x30, 'a'],
      [0x31, 'b'],
    ]);
  });

  it('makes a Word CID font usable: Unicode map, post table, aligned tables', () => {
    const pdf = corpusFile('public/nist-sp800-63b-large.pdf');
    const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
    const page = doc.loadPage(0) as mupdf.PDFPage;
    const type0 = page.getObject().getInheritable('Resources').get('Font').get('C2_0');
    const raw = type0
      .get('DescendantFonts')
      .get(0)
      .get('FontDescriptor')
      .get('FontFile2')
      .readStream()
      .asUint8Array();
    expect(hasTable(raw, 'cmap')).toBe(false);
    expect(hasTable(raw, 'post')).toBe(false);
    const map = new Map<number, number>();
    for (const [cid, t] of parseToUnicode(type0.get('ToUnicode').readStream().asString()))
      map.set(t.codePointAt(0)!, cid);
    const fixed = repackSfnt(raw.slice(), { cmap: buildCmap(map), post: minimalPost() });
    expect(hasTable(fixed, 'cmap') && hasTable(fixed, 'post')).toBe(true);
    expect([...coverage(fixed)!].map((c) => String.fromCodePoint(c)).join('')).toBe(' 1Agstu');
    expect(new mupdf.Font('x', fixed).encodeCharacter('A')).toBeGreaterThan(0);
  });

  it('picks the same-named font that draws the most letters', () => {
    const pdf = corpusFile('public/nist-sp800-63b-large.pdf');
    const page = mupdf.Document.openDocument(pdf, 'application/pdf').loadPage(0);
    const file = embeddedFontFile(page, 'Calibri')!;
    expect(file.covered!.size).toBeGreaterThan(50);
    expect(unicodeRange(new Set([0x20, 0x41, 0x42, 0x43, 0xe9]))).toBe('U+20, U+41-43, U+E9');
  });
});
