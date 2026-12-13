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
});
