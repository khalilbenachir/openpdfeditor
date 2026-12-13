import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import { pageText } from '../src/blocks';
import { corpusFile } from './helpers';

const blocks = (file: string, page = 0) =>
  pageText(
    mupdf.Document.openDocument(corpusFile(`public/${file}`), 'application/pdf').loadPage(page),
    page,
  );
const find = (file: string, start: string) =>
  blocks(file).blocks.find((b) => b.text.startsWith(start))!;

describe('text blocks', () => {
  it('keeps a justified paragraph together and splits at first-line indents', () => {
    const paras = blocks('gen-justified-book.pdf').blocks;
    expect(paras.map((b) => b.lines.length)).toEqual([1, 5, 5, 5, 5, 5, 5]);
    expect(paras[1]!.lineHeight).toBeCloseTo(1.5, 1);
  });

  it('keeps columns apart', () => {
    const left = find('gen-two-column-article.pdf', 'The committee met');
    expect(left.lines.length).toBeGreaterThan(5);
    expect(left.lines.every((l) => l.bbox[2] < 300)).toBe(true);
  });

  it('keeps table cells apart', () => {
    const cells = blocks('gen-table-report.pdf').blocks.map((b) => b.text);
    expect(cells).toContain('Region');
    expect(cells).toContain('Q1');
    expect(cells).toContain('North');
  });

  it('detects centred and right-aligned text, bold and italic', () => {
    expect(find('gen-letter-aligned.pdf', 'Letter of Recommendation')).toMatchObject({
      align: 'center',
      font: { bold: true, family: 'sans' },
    });
    expect(find('gen-letter-aligned.pdf', 'Claire Martin').align).toBe('end');
    expect(find('gen-two-column-article.pdf', 'A short report').font).toMatchObject({
      italic: true,
      family: 'serif',
    });
    expect(find('gen-monospace-code.pdf', 'npm install').font.family).toBe('mono');
  });

  it('reads Arabic in reading order, Latin words left to right', () => {
    expect(blocks('gen-arabic-letter.pdf').blocks[0]!.text).toBe('إعلان عن ورشة عمل');
    const mixed = blocks('gen-mixed-ar-en.pdf').blocks.map((b) => b.text);
    expect(mixed[0]).toBe('دليل استخدام PDF');
    expect(mixed[1]).toContain('زر Download لحفظ');
  });

  it('reads text inside form XObjects and on rotated pages', () => {
    expect(find('gen-form-xobject-text.pdf', 'This paragraph lives').lines).toHaveLength(3);
    expect(find('gen-rotated-page.pdf', 'Landscape page').font.bold).toBe(true);
  });

  it('flags scanned pages', () => {
    expect(blocks('scanned-page-generated.pdf')).toEqual({ blocks: [], scanned: true });
  });
});
