/**
 * Corpus checks: for every committed corpus file, apply a fixed edit list and
 * compare a text summary with a stored snapshot. A change in MuPDF or in
 * apply() that alters output shows up here. Update with `pnpm test:update`
 * and review the snapshot diff before committing.
 */
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inspectPdf, type OpInput } from '../src';
import { CORPUS, corpusFile, run } from './helpers';

const files = readdirSync(CORPUS + 'public')
  // Encrypted files need a password; they are covered by view.test.ts.
  .filter((f) => f.endsWith('.pdf') && !f.startsWith('password-'))
  .sort();

describe.each(files)('corpus: %s', (name) => {
  it('applies the standard edit list', async () => {
    const pdf = corpusFile(`public/${name}`);
    const before = inspectPdf(pdf, { maxPages: 1 });
    const last = before.pageCount - 1;
    const ops: OpInput[] = [
      {
        type: 'addText',
        page: 0,
        at: [36, 30],
        text: 'OpenPDFEditor check · تحقق',
        size: 9,
        color: [0.11, 0.36, 1],
      },
      { type: 'whiteout', page: 0, rect: [0, 0, 20, 20] },
      { type: 'rotatePage', page: last, angle: 90 },
      { type: 'insertBlankPage', at: before.pageCount },
    ];
    const { info, reports } = await run(pdf, ops);
    expect(info.pageCount).toBe(before.pageCount + 1);
    expect(info.pages[0]!.text).toContain('OpenPDFEditor check');
    expect({
      pageCount: info.pageCount,
      firstPage: {
        width: Math.round(info.pages[0]!.width),
        lines: info.pages[0]!.lines.length,
        images: info.pages[0]!.images,
      },
      warnings: reports.flatMap((r) => r.warnings),
    }).toMatchSnapshot();
  });

  it('applies the editor edit list (Edit PDF, Add mode)', async () => {
    const pdf = corpusFile(`public/${name}`);
    const before = inspectPdf(pdf, { maxPages: 1 });
    const ops: OpInput[] = [
      { type: 'insertBlankPage', at: before.pageCount, width: 612, height: 792 },
      {
        type: 'addText',
        page: 0,
        at: [40, 60],
        width: 200,
        align: 'center',
        text: 'Boxed and centred\nSecond line',
        size: 11,
        font: { source: 'fallback', family: 'serif', weight: 700, italic: true },
      },
      {
        type: 'addText',
        page: 0,
        at: [260, 60],
        text: 'Signature',
        size: 20,
        font: { source: 'fallback', family: 'handwriting', weight: 400, italic: false },
        color: [0.05, 0.1, 0.35],
      },
      {
        type: 'addPath',
        page: 0,
        segments: [
          { op: 'M', to: [40, 80] },
          { op: 'L', to: [140, 80] },
          { op: 'L', to: [140, 120] },
          { op: 'L', to: [40, 120] },
          { op: 'Z' },
        ],
        stroke: { color: [1, 0, 0], width: 2 },
        fill: { color: [1, 1, 0.6], opacity: 0.5 },
      },
      { type: 'markText', page: 0, kind: 'highlight', quads: [[40, 50, 240, 50, 40, 64, 240, 64]] },
      { type: 'addText', page: before.pageCount, at: [72, 72], text: 'On the new page', size: 12 },
      { type: 'movePage', from: before.pageCount, to: 0 },
    ];
    const { info, reports } = await run(pdf, ops);
    expect(info.pageCount).toBe(before.pageCount + 1);
    expect(info.pages[0]!.text).toContain('On the new page');
    expect(info.pages[1]!.text).toContain('Boxed and centred');
    expect(info.pages[1]!.annotations.map((a) => a.type)).toContain('Highlight');
    expect({
      pageCount: info.pageCount,
      fonts: [...new Set(reports.flatMap((r) => r.fontsUsed ?? []))].sort(),
      warnings: reports.flatMap((r) => r.warnings),
    }).toMatchSnapshot();
  });
});
