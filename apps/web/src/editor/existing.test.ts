import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apply, inspectPdf } from '@ope/pdf-ops';
import { nodeFontLoader } from '@ope/pdf-ops/node';
import { ViewDocument } from '@ope/pdf-ops/view';
import { editableText, toExistingItem } from './existing';
import { initialDoc, isChanged, removeItems, toOps, type EditorDoc } from './model';

const file = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../../corpus/public/${name}`, import.meta.url)));

function blocksOf(pdf: Uint8Array, page = 0) {
  const { doc } = ViewDocument.open(pdf);
  return doc!.blocks(page).blocks;
}

async function run(pdf: Uint8Array, doc: EditorDoc) {
  const { ops } = toOps(doc, doc.pages.length);
  return inspectPdf((await apply(pdf, ops, { loadFont: nodeFontLoader })).pdf);
}

describe('existing text', () => {
  it('joins soft-wrapped lines and keeps hard breaks', () => {
    const line = (text: string, x1: number) => ({
      text,
      bbox: [0, 0, x1, 10] as [number, number, number, number],
      baseline: 8,
    });
    expect(
      editableText({
        size: 10,
        rtl: false,
        lines: [line('A long line that fills the', 300), line('box, then ends.', 120)],
      }),
    ).toBe('A long line that fills the box, then ends.');
    expect(
      editableText({
        size: 10,
        rtl: false,
        lines: [line('Example Studio', 90), line('12 Rue des Exemples', 120)],
      }),
    ).toBe('Example Studio\n12 Rue des Exemples');
    expect(
      editableText({
        size: 10,
        rtl: false,
        lines: [line('a representa-', 300), line('tion model', 80)],
      }),
    ).toBe('a representation model');
  });

  it('an untouched block makes no operation; a changed one replaces it', async () => {
    const pdf = file('gen-letter-aligned.pdf');
    const block = blocksOf(pdf).find((b) => b.text.startsWith('To whom'))!;
    const item = toExistingItem(block, 'p0', [1, 1, 1]);
    const doc = { ...initialDoc([[595, 842]]), items: [item] };
    expect(isChanged(item)).toBe(false);
    expect(toOps(doc, 1).ops).toEqual([]);
    const changed = { ...doc, items: [{ ...item, text: 'To the team' }] };
    const [op] = toOps(changed, 1).ops;
    expect(op).toMatchObject({
      type: 'replaceText',
      align: 'center',
      fit: 'shrink',
      text: 'To the team',
    });
    expect((await run(pdf, changed)).pages[0]!.text).toContain('To the team');
  });

  it('a start-aligned line grows past its old end instead of shrinking', async () => {
    const pdf = file('gen-resume-sidebar.pdf');
    const block = blocksOf(pdf).find((b) => b.text === 'SKILLS')!;
    const item = toExistingItem(block, 'p0', [0.11, 0.2, 0.34]);
    const doc = { ...initialDoc([[595, 842]]), items: [{ ...item, text: 'SKILLS AND TOOLS' }] };
    const [op] = toOps(doc, 1).ops;
    expect(op).toMatchObject({ type: 'moveText', to: [block.bbox[0], block.lines[0]!.baseline] });
    const out = await run(pdf, doc);
    const row = out.pages[0]!.lines.filter(
      (l) => Math.abs(l.bbox[1] - block.lines[0]!.bbox[1]) < 2,
    );
    expect(row.map((l) => l.text).join('')).toContain('SKILLS');
    expect(Math.min(...row.map((l) => l.bbox[0]))).toBeCloseTo(block.bbox[0], 0);
    expect(Math.max(...row.map((l) => l.bbox[2]))).toBeGreaterThan(block.bbox[2] + 20);
  });

  it('moving gives moveText, deleting gives deleteText, both before drawings', async () => {
    const pdf = file('gen-ghostscript-memo.pdf');
    const [memo, to] = blocksOf(pdf);
    const a = { ...toExistingItem(memo!, 'p0', [1, 1, 1]), x: memo!.bbox[0] + 100 };
    const b = toExistingItem(to!, 'p0', [1, 1, 1]);
    let doc: EditorDoc = { ...initialDoc([[595, 842]]), items: [a, b] };
    doc = removeItems(doc, new Set([b.id]));
    expect(doc.items).toHaveLength(2);
    const { ops } = toOps(doc, 1);
    expect(ops.map((o) => o.type)).toEqual(['deleteText', 'moveText']);
    const out = await run(pdf, doc);
    expect(out.pages[0]!.lines.find((l) => l.text.includes('MEMO'))!.bbox[0]).toBeGreaterThan(160);
    expect(out.pages[0]!.text).not.toContain('All staff');
  });
});
