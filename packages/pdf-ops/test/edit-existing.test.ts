/**
 * Phase 5: change, move and delete existing text on every corpus file, using
 * the same text blocks the editor shows (pageText). Private files run when present.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import { pageText, type OpInput, type TextBlock } from '../src';
import { CORPUS, corpusFile, run } from './helpers';

const files = [
  ...readdirSync(CORPUS + 'public')
    .filter((f) => f.endsWith('.pdf') && !f.startsWith('password-'))
    .map((f) => `public/${f}`),
  ...['private/arxiv-bert-two-column.pdf', 'private/un-resolution-ar-word.pdf'].filter((f) =>
    existsSync(CORPUS + f),
  ),
].sort();

const compact = (s: string) => s.replace(/\s+/g, '');

/** First page with editable blocks of real words (up to three are used). */
function pick(pdf: Uint8Array) {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  for (let p = 0; p < Math.min(doc.countPages(), 3); p++) {
    const blocks = pageText(doc.loadPage(p), p).blocks.filter(
      (b) => !b.unreadable && compact(b.text).length >= 4,
    );
    if (blocks.length >= 1) return { page: p, blocks };
  }
  return null;
}

const style = (b: TextBlock) => ({
  font: {
    source: 'embedded' as const,
    family: b.font.name,
    weight: b.font.bold ? 700 : 400,
    italic: b.font.italic,
  },
  size: b.size,
  color: b.color,
  lineHeight: b.lineHeight,
});

describe.each(files)('edit existing text: %s', (name) => {
  const pdf = corpusFile(name);
  const target = pick(pdf);

  it.skipIf(!target)('replaces, moves and deletes text blocks', async () => {
    const { page, blocks } = target!;
    const [a, b, c] = [blocks[0]!, blocks[1], blocks[2]];
    const rtl = a.rtl;
    const newText = rtl ? 'نص جديد هنا' : 'Changed by the editor';
    const ops: OpInput[] = [
      {
        type: 'replaceText',
        page,
        quads: a.quads,
        text: newText,
        ...style(a),
        align: a.align,
        fit: a.lines.length > 1 ? 'wrap' : 'shrink',
      },
    ];
    if (b)
      ops.push({
        type: 'moveText',
        page,
        quads: b.quads,
        text: b.text,
        ...style(b),
        to: [b.lines[0]!.bbox[0] + 30, b.lines[0]!.baseline + 12],
      });
    if (c) ops.push({ type: 'deleteText', page, quads: c.quads });
    const { info, reports } = await run(pdf, ops);
    const text = compact(info.pages[page]!.text);
    expect(text).toContain(compact(newText));
    if (c) {
      // The deleted block's text is gone, unless the same words appear elsewhere on the page.
      const before = compact(inspectText(pdf, page));
      const count = (hay: string, needle: string) => hay.split(needle).length - 1;
      expect(count(text, compact(c.text))).toBe(Math.max(0, count(before, compact(c.text)) - 1));
    }
    expect({
      page,
      kinds: [a, b, c]
        .filter((x) => x !== undefined)
        .map((x) => `${x.font.family}${x.font.bold ? '-bold' : ''}${x.rtl ? '-rtl' : ''}`),
      fontReplaced: reports.map((r) => !!r.fontReplaced),
      fonts: reports.map((r) => r.fontsUsed ?? []),
      warnings: reports.flatMap((r) => r.warnings),
    }).toMatchSnapshot();
  });

  it.runIf(name.includes('scanned'))('says a scanned page is an image', () => {
    const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
    expect(pageText(doc.loadPage(0), 0).scanned).toBe(true);
  });
});

function inspectText(pdf: Uint8Array, page: number): string {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  return doc.loadPage(page).toStructuredText('preserve-whitespace').asText();
}

describe('Arabic replacement', () => {
  const arabicFiles = [
    'public/wikipedia-ar-rabat.pdf',
    'public/gen-arabic-letter.pdf',
    'public/gen-mixed-ar-en.pdf',
    'public/wikipedia-ar-en-mixed-pdf-article.pdf',
  ];
  it.each(arabicFiles)(
    '%s: shaped with HarfBuzz in a Naskh font and readable back',
    async (name) => {
      const pdf = corpusFile(name);
      const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
      const block = pageText(doc.loadPage(0), 0).blocks.find(
        (b) => b.rtl && !b.unreadable && b.lines.length === 1 && compact(b.text).length > 6,
      )!;
      expect(block).toBeDefined();
      const text = 'تم تعديل هذا السطر';
      const { info, reports } = await run(pdf, [
        {
          type: 'replaceText',
          page: 0,
          quads: block.quads,
          text,
          ...style(block),
          align: block.align,
          fit: 'shrink',
        },
      ]);
      expect(reports[0]!.fontsUsed!.some((f) => f.startsWith('NotoNaskhArabic'))).toBe(true);
      const line = info.pages[0]!.lines.find((l) => compact(l.text).includes(compact(text)));
      expect(line, 'the new Arabic text reads back in reading order').toBeDefined();
      expect(line!.bbox[2]).toBeLessThanOrEqual(block.bbox[2] + 1);
    },
  );
});

describe('letters the embedded font lacks', () => {
  const nist = () => corpusFile('public/nist-sp800-63b-large.pdf');
  const block = (pdf: Uint8Array) =>
    pageText(mupdf.Document.openDocument(pdf, 'application/pdf').loadPage(0), 0).blocks.find((b) =>
      b.text.startsWith('The attached publication'),
    )!;

  it('keep Calibri for the letters it has and use Carlito (same widths) for the rest', async () => {
    const pdf = nist();
    const b = block(pdf);
    const { reports } = await run(pdf, [
      {
        type: 'replaceText',
        page: 0,
        quads: b.quads,
        text: b.text + ' Zoë quickly jumped.',
        ...style(b),
        align: b.align,
        fit: 'wrap',
      },
    ]);
    expect(reports[0]!.fontsUsed).toContain('Calibri');
    expect(reports[0]!.fontsUsed!.some((f) => f.startsWith('Carlito'))).toBe(true);
    expect(reports[0]!.fontReplaced).toBe(true);
  });

  it('use the real family from a font file before any look-alike', async () => {
    const pdf = nist();
    const b = block(pdf);
    const realFamily = new Uint8Array(
      readFileSync(new URL('../fonts/Carlito-Regular.ttf', import.meta.url)),
    );
    const { info, reports } = await run(
      pdf,
      [
        {
          type: 'replaceText',
          page: 0,
          quads: b.quads,
          text: 'Zoë quickly jumped.',
          ...style(b),
          font: { ...style(b).font, asset: 'calibri-real' },
          align: b.align,
          fit: 'wrap',
        },
      ],
      { 'calibri-real': realFamily },
    );
    expect(reports[0]!.fontsUsed).toContain('asset:calibri-real');
    expect(reports[0]!.fontReplaced).toBe(false);
    expect(info.pages[0]!.text.replace(/\s/g, '')).toContain('Zoëquicklyjumped.');
    const line = info.pages[0]!.lines.find((l) => l.text.includes('quickly'))!;
    expect(line.fonts.join(' ')).toContain('Carlito');
  });
});
