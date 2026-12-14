import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apply, inspectPdf } from '@ope/pdf-ops';
import { nodeFontLoader } from '@ope/pdf-ops/node';
import {
  align,
  copyItems,
  firstBaseline,
  historyReducer,
  initialDoc,
  reorder,
  toOps,
  type EditorDoc,
  type History,
  type PdfImageItem,
  type TextItem,
} from './model';

const invoice = () =>
  new Uint8Array(
    readFileSync(new URL('../../../../corpus/public/invoice-generated.pdf', import.meta.url)),
  );
const w9 = () =>
  new Uint8Array(
    readFileSync(new URL('../../../../corpus/public/irs-w9-form.pdf', import.meta.url)),
  );

async function run(pdf: Uint8Array, doc: EditorDoc, pageCount: number) {
  const { ops, assets } = toOps(doc, pageCount);
  const out = await apply(pdf, ops, { assets, loadFont: nodeFontLoader });
  return inspectPdf(out.pdf);
}

const text = (over: Partial<TextItem> = {}): TextItem => ({
  id: 't1',
  page: 'p0',
  kind: 'text',
  x: 100,
  y: 100,
  w: 200,
  h: 20,
  text: 'Hello from the editor',
  family: 'sans',
  size: 12,
  color: [0, 0, 0],
  bold: false,
  italic: false,
  align: 'start',
  lineHeight: 1.2,
  ...over,
});

describe('toOps', () => {
  it('puts a text box where the screen shows it', async () => {
    const doc = { ...initialDoc([[595, 842]]), items: [text()] };
    const info = await run(invoice(), doc, 1);
    const line = info.pages[0]!.lines.find((l) => l.text.includes('Hello from the editor'))!;
    expect(line.bbox[0]).toBeCloseTo(100, 0);
    // The line box starts near the top of the text box.
    expect(Math.abs(line.bbox[1] - 100)).toBeLessThan(4);
  });

  it('adds a blank page, rotates, deletes and reorders pages', async () => {
    const base = initialDoc(Array.from({ length: 6 }, () => [612, 792] as [number, number]));
    const pages = base.pages;
    const doc: EditorDoc = {
      ...base,
      // New order: page 3, a blank page, page 1 (rotated). Pages 2, 4, 5, 6 deleted.
      pages: [
        pages[2]!,
        { key: 'blank', source: null, size: [300, 300], rotation: 0 },
        { ...pages[0]!, rotation: 90 },
      ],
      items: [text({ page: 'blank', text: 'On the blank page' })],
    };
    const info = await run(w9(), doc, 6);
    expect(info.pageCount).toBe(3);
    expect(info.pages[0]!.text).toContain('Page 3');
    expect(info.pages[1]!.text).toContain('On the blank page');
    expect(info.pages[1]!.width).toBe(300);
    expect(info.pages[2]!.rotation).toBe(90);
    expect(info.pages[2]!.text).toContain('Request for Taxpayer');
  });

  it('draws shapes, ink, symbols and whiteout without errors', async () => {
    const doc: EditorDoc = {
      ...initialDoc([[595, 842]]),
      items: [
        {
          id: 'a',
          page: 'p0',
          kind: 'shape',
          shape: 'rect',
          x: 50,
          y: 50,
          w: 100,
          h: 50,
          stroke: [1, 0, 0],
          width: 2,
          fill: null,
          flipX: false,
          flipY: false,
        },
        {
          id: 'b',
          page: 'p0',
          kind: 'shape',
          shape: 'ellipse',
          x: 50,
          y: 150,
          w: 100,
          h: 50,
          stroke: [0, 0, 1],
          width: 2,
          fill: [0, 1, 0],
          flipX: false,
          flipY: false,
        },
        {
          id: 'c',
          page: 'p0',
          kind: 'shape',
          shape: 'arrow',
          x: 200,
          y: 50,
          w: 100,
          h: 50,
          stroke: [0, 0, 0],
          width: 2,
          fill: null,
          flipX: true,
          flipY: false,
        },
        {
          id: 'd',
          page: 'p0',
          kind: 'ink',
          x: 300,
          y: 300,
          w: 100,
          h: 40,
          strokes: [
            [
              [0, 0],
              [0.5, 1],
              [1, 0],
            ],
          ],
          color: [0, 0, 0],
          width: 2,
        },
        {
          id: 'e',
          page: 'p0',
          kind: 'symbol',
          symbol: 'check',
          x: 400,
          y: 400,
          w: 16,
          h: 16,
          color: [0, 0.5, 0],
        },
        {
          id: 'f',
          page: 'p0',
          kind: 'symbol',
          symbol: 'dot',
          x: 420,
          y: 400,
          w: 16,
          h: 16,
          color: [0, 0, 0],
        },
        { id: 'g', page: 'p0', kind: 'whiteout', x: 0, y: 0, w: 50, h: 50 },
      ],
    };
    const { ops } = toOps(doc, 1);
    expect(ops.map((o) => o.type)).toEqual([
      'addPath',
      'addPath',
      'addPath',
      'addPath',
      'addPath',
      'addPath',
      'whiteout',
    ]);
    const info = await run(invoice(), doc, 1);
    expect(info.pageCount).toBe(1);
  });
});

describe('history', () => {
  it('undoes and redoes, and live updates after a checkpoint make one step', () => {
    const d0 = initialDoc([[100, 100]]);
    const d1 = { ...d0, items: [text()] };
    const d2 = { ...d1, items: [text({ x: 150 })] };
    const d3 = { ...d1, items: [text({ x: 200 })] };
    let h: History = { doc: d0, past: [], future: [] };
    h = historyReducer(h, { type: 'set', doc: d1 });
    h = historyReducer(h, { type: 'checkpoint' });
    h = historyReducer(h, { type: 'set', doc: d2, record: false });
    h = historyReducer(h, { type: 'set', doc: d3, record: false });
    expect(h.past).toHaveLength(2);
    h = historyReducer(h, { type: 'undo' });
    expect(h.doc).toBe(d1);
    h = historyReducer(h, { type: 'undo' });
    expect(h.doc).toBe(d0);
    h = historyReducer(h, { type: 'redo' });
    expect(h.doc).toBe(d1);
  });
});

describe('arranging', () => {
  it('reorders and aligns items', () => {
    const doc = {
      ...initialDoc([[100, 100]]),
      items: [text({ id: 'a', x: 10 }), text({ id: 'b', x: 50, w: 100 })],
    };
    expect(reorder(doc, new Set(['a']), 'front').items.map((i) => i.id)).toEqual(['b', 'a']);
    expect(reorder(doc, new Set(['b']), 'backward').items.map((i) => i.id)).toEqual(['b', 'a']);
    const right = align(doc, new Set(['a', 'b']), 'right').items as TextItem[];
    expect(right.map((i) => i.x + i.w)).toEqual([210, 210]);
  });

  it('computes the first baseline like a CSS line box', () => {
    expect(firstBaseline({ family: 'sans', size: 10, lineHeight: 1.2 })).toBeCloseTo(
      0.415 + 9.05,
      2,
    );
  });
});

const photo = (over: Partial<PdfImageItem> = {}): PdfImageItem => {
  const original = {
    index: 1,
    bbox: [10, 10, 110, 60] as [number, number, number, number],
    x: 10,
    y: 10,
    w: 100,
    h: 50,
    rotate: 0,
    flipped: false,
    clip: null,
  };
  return {
    id: 'i1',
    page: 'p0',
    kind: 'pdfImage',
    ...original,
    rotate: 0,
    deleted: false,
    preview: 'prev',
    replace: null,
    original,
    ...over,
  };
};

describe('images from the file, notes and forms', () => {
  it('sends nothing for an image that was only selected', () => {
    const doc = { ...initialDoc([[595, 842]]), items: [photo()] };
    expect(toOps(doc, 1).ops).toEqual([]);
  });

  it('turns moves, replacements and deletions into image operations, last image first', () => {
    const doc: EditorDoc = {
      ...initialDoc([[595, 842]]),
      assets: { new: { bytes: new Uint8Array([1]), mime: 'image/png' } },
      items: [
        photo({ x: 20, replace: 'new' }),
        photo({ id: 'i2', original: { ...photo().original, index: 3 }, deleted: true }),
      ],
    };
    const { ops, assets } = toOps(doc, 1);
    expect(ops).toEqual([
      { type: 'deleteImage', page: 0, image: 3, bbox: [10, 10, 110, 60] },
      {
        type: 'editImage',
        page: 0,
        image: 1,
        bbox: [10, 10, 110, 60],
        rect: [20, 10, 120, 60],
        rotate: 0,
        asset: 'new',
      },
    ]);
    expect(Object.keys(assets)).toEqual(['new']);
  });

  it('copies an image from the file as a new image', () => {
    const [copy] = copyItems([photo()], 10);
    expect(copy).toMatchObject({ kind: 'image', asset: 'prev', x: 20, y: 20 });
  });

  it('writes notes, field values and flattening', async () => {
    const pdf = w9();
    const name = inspectPdf(pdf).fields.find((f) => f.type === 'text')!.name;
    const doc: EditorDoc = {
      ...initialDoc(inspectPdf(pdf).pages.map((p) => [p.width, p.height])),
      items: [
        {
          id: 'n1',
          page: 'p0',
          kind: 'note',
          x: 300,
          y: 300,
          w: 20,
          h: 20,
          text: 'Looks good',
          color: [1, 0.8, 0.2],
        },
      ],
      fields: { [name]: 'Grace Hopper' },
    };
    const filled = await run(pdf, doc, 6);
    expect(filled.fields.find((f) => f.name === name)!.value).toBe('Grace Hopper');
    expect(filled.pages[0]!.annotations.find((a) => a.type === 'Text')!.contents).toBe(
      'Looks good',
    );
    const flat = await run(pdf, { ...doc, flatten: true }, 6);
    expect(flat.fields).toEqual([]);
    expect(flat.pages[0]!.text).toContain('Grace Hopper');
  });
});
