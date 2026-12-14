/**
 * Image operations on real files: for ten corpus files with images, move,
 * resize, rotate, delete and replace the first image of a page, then read the
 * images back from the output. Boxes are compared with stored snapshots;
 * update with `pnpm test:update` and review the diff.
 */
import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import { apply, type OpInput, type Rect } from '../src';
import { pageImages } from '../src/images';
import { corpusFile, solidPng } from './helpers';

/** File and the page (0-based) whose first image is edited. */
const FILES: [string, number][] = [
  ['gen-images-handmade.pdf', 0],
  ['gen-letterhead-logo.pdf', 0],
  ['gen-photo-resume.pdf', 0],
  ['gen-product-catalogue.pdf', 0],
  ['gen-rotated-images.pdf', 0],
  ['nist-sp800-53r5-large.pdf', 2],
  ['nist-sp800-63b-large.pdf', 0],
  ['scanned-page-generated.pdf', 0],
  ['wikipedia-ar-en-mixed-pdf-article.pdf', 0],
  ['wikipedia-ar-rabat.pdf', 0],
];

const round = (r: number[]) => r.map((v) => Math.round(v * 10) / 10);

function images(pdf: Uint8Array, page: number) {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf').asPDF()!;
  return pageImages(doc.loadPage(page) as mupdf.PDFPage);
}

describe.each(FILES)('image ops: %s', (name, page) => {
  const pdf = corpusFile(`public/${name}`);
  const before = images(pdf, page);
  const first = before[0]!;
  const [cx, cy] = first.centre;
  const box = (dx: number, dy: number, k = 1): Rect => [
    cx + dx - (first.width * k) / 2,
    cy + dy - (first.height * k) / 2,
    cx + dx + (first.width * k) / 2,
    cy + dy + (first.height * k) / 2,
  ];
  const base = { page, image: 0, bbox: first.bbox };
  const cases: [string, OpInput, (after: ReturnType<typeof images>) => void][] = [
    [
      'move',
      { type: 'editImage', ...base, rect: box(20, 15), rotate: first.rotate },
      (after) => {
        const moved = after.find((i) => Math.abs(i.centre[0] - cx - 20) < 0.5)!;
        expect(moved.centre[1]).toBeCloseTo(cy + 15, 1);
        expect(moved.width).toBeCloseTo(first.width, 1);
      },
    ],
    [
      'resize',
      { type: 'editImage', ...base, rect: box(0, 0, 0.5), rotate: first.rotate },
      (after) => {
        const small = after.find((i) => Math.abs(i.width - first.width / 2) < 0.5)!;
        expect(small.height).toBeCloseTo(first.height / 2, 1);
      },
    ],
    [
      'rotate',
      { type: 'editImage', ...base, rect: box(0, 0), rotate: first.rotate + 90 },
      (after) => {
        const turned = after.find(
          (i) => Math.abs((((i.rotate - first.rotate - 90) % 360) + 360) % 360) < 0.1,
        );
        expect(turned).toBeDefined();
      },
    ],
    [
      'delete',
      { type: 'deleteImage', ...base },
      (after) => expect(after).toHaveLength(before.length - 1),
    ],
    [
      'replace',
      { type: 'editImage', ...base, rect: box(0, 0), rotate: 0, asset: 'new' },
      (after) => expect(after).toHaveLength(before.length),
    ],
  ];

  it.each(cases)(
    '%s',
    async (_label, op, check) => {
      const { pdf: out, reports } = await apply(pdf, [op], {
        assets: { new: solidPng([0, 90, 200]) },
      });
      const after = images(out, page);
      check(after);
      expect({
        before: round(first.bbox),
        after: after.slice(0, 4).map((i) => round(i.bbox)),
        count: after.length,
        warnings: reports[0]!.warnings,
      }).toMatchSnapshot();
    },
    60_000,
  );
});
