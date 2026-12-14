import { describe, expect, it } from 'vitest';
import { createJobBody, extractFiles, fileRefs, injectFiles, pdfCall } from '../src/index.js';

describe('extractFiles / injectFiles', () => {
  it('swaps byte arrays for references and back', () => {
    const a = new Uint8Array([1]);
    const b = new Uint8Array([2]);
    const call = {
      fn: 'merge',
      args: [
        [
          { bytes: a, password: undefined },
          { bytes: b, password: 'x' },
        ],
      ],
    };
    const { value, files } = extractFiles(call);
    expect(files).toEqual([a, b]);
    expect(value).toEqual({
      fn: 'merge',
      args: [[{ bytes: { $file: 0 } }, { bytes: { $file: 1 }, password: 'x' }]],
    });
    expect(JSON.parse(JSON.stringify(value))).toEqual(value);
    expect(injectFiles(value, files)).toEqual({
      fn: 'merge',
      args: [[{ bytes: a }, { bytes: b, password: 'x' }]],
    });
    expect(fileRefs(value)).toEqual([0, 1]);
  });

  it('drops trailing undefined arguments', () => {
    const { value } = extractFiles({ fn: 'unlock', args: [new Uint8Array(1), undefined] });
    expect(value).toEqual({ fn: 'unlock', args: [{ $file: 0 }] });
  });

  it('fails on a missing file', () => {
    expect(() => injectFiles({ $file: 3 }, [])).toThrow(/Missing file 3/);
  });
});

describe('pdfCall', () => {
  it('accepts every browser tool call', () => {
    const f = { $file: 0 };
    const calls = [
      { fn: 'merge', args: [[{ bytes: f }, { bytes: { $file: 1 }, password: 'pw' }]] },
      { fn: 'split', args: [f, { mode: 'ranges', ranges: [[0, 1]], merge: true }] },
      { fn: 'split', args: [f, { mode: 'every', every: 2 }, null] },
      { fn: 'split', args: [f, { mode: 'size', maxBytes: 1_000_000 }] },
      { fn: 'organize', args: [f, [{ source: 1, rotate: 90 }, { blank: [595, 842] }]] },
      { fn: 'compress', args: [f, 'extreme'] },
      { fn: 'protect', args: [f, 'secret'] },
      { fn: 'unlock', args: [f, 'secret'] },
      { fn: 'pdfToJpg', args: [f, { mode: 'pages', dpi: 150, quality: 90 }] },
      { fn: 'pdfToJpg', args: [f, { mode: 'images' }] },
      {
        fn: 'imagesToPdf',
        args: [[f, { $file: 1 }], { pageSize: 'a4', orientation: 'auto', margin: 20 }],
      },
    ];
    for (const c of calls) expect(pdfCall.safeParse(c).success, JSON.stringify(c)).toBe(true);
    expect(pdfCall.parse(calls[2]).args[2]).toBeUndefined();
  });

  it('refuses unknown functions and bad arguments', () => {
    const f = { $file: 0 };
    for (const c of [
      { fn: 'apply', args: [f] },
      { fn: 'compress', args: [f, 'max'] },
      { fn: 'organize', args: [f, [{ source: 1, rotate: 45 }]] },
      { fn: 'split', args: [{ $file: -1 }, { mode: 'every', every: 1 }] },
      { fn: 'pdfToJpg', args: [f, { mode: 'pages', dpi: 5000 }] },
      { fn: 'merge', args: [[{ bytes: f, extra: 1 }]] },
    ])
      expect(pdfCall.safeParse(c).success, JSON.stringify(c)).toBe(false);
  });
});

describe('createJobBody', () => {
  it('needs a known tool and at least one file', () => {
    expect(
      createJobBody.safeParse({ tool: 'word-to-pdf', files: [{ name: 'a.docx', size: 10 }] })
        .success,
    ).toBe(true);
    expect(
      createJobBody.safeParse({ tool: 'ocr', files: [{ name: 'a.pdf', size: 10 }] }).success,
    ).toBe(false);
    expect(createJobBody.safeParse({ tool: 'word-to-pdf', files: [] }).success).toBe(false);
  });
});
