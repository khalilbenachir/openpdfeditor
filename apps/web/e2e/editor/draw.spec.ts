import { expect, test } from '@playwright/test';
import {
  download,
  dragOn,
  inspectPdf,
  isRed,
  isWhite,
  lineWith,
  openEditor,
  original,
  pixelsAt,
  setColor,
  tool,
} from './helpers';

// A clear area of page 1 of the W-9, below the form fields.
const AREA = { x: 360, y: 660 };

test.describe('drawing and shapes', () => {
  test.beforeEach(async ({ page }) => {
    await openEditor(page);
    await setColor(page, '#e01010');
  });

  test('draws freehand', async ({ page }) => {
    await tool(page, 'Draw').click();
    await dragOn(page, [AREA.x, AREA.y], [AREA.x + 100, AREA.y], 'p0', 12);
    await expect(page.locator('[data-item="ink"]')).toHaveCount(1);
    const bytes = await download(page);
    const near: [number, number][] = [];
    for (let dy = -3; dy <= 3; dy++) near.push([AREA.x + 50, AREA.y + dy]);
    expect(pixelsAt(bytes, 0, near).some(isRed)).toBe(true);
  });

  for (const [name, item, probe] of [
    ['Rectangle', 'shape', [AREA.x, AREA.y + 20]],
    ['Ellipse', 'shape', [AREA.x, AREA.y + 20]],
    ['Line', 'shape', [AREA.x + 50, AREA.y + 20]],
    ['Arrow', 'shape', [AREA.x + 50, AREA.y + 20]],
  ] as const) {
    test(`draws a ${name.toLowerCase()}`, async ({ page }) => {
      await tool(page, name).click();
      await dragOn(page, [AREA.x, AREA.y], [AREA.x + 100, AREA.y + 40]);
      await expect(page.locator(`[data-item="${item}"]`)).toHaveCount(1);
      const bytes = await download(page);
      // Probe the outline: left edge for boxes, the middle of the diagonal for lines.
      const [px, py] = probe;
      const pts: [number, number][] = [
        [px, py],
        [px + 1, py],
        [px - 1, py],
        [px, py + 1],
        [px, py - 1],
      ];
      expect(pixelsAt(bytes, 0, pts).some(isRed)).toBe(true);
    });
  }

  test('whites out existing content', async ({ page }) => {
    const title = lineWith(original(), 0, 'Request for Taxpayer');
    const [x0, y0, x1, y1] = title.bbox;
    await tool(page, 'Whiteout').click();
    await dragOn(page, [x0 - 2, y0 - 2], [x1 + 2, y1 + 2]);
    await expect(page.locator('[data-item="whiteout"]')).toHaveCount(1);
    const bytes = await download(page);
    const probe: [number, number][] = Array.from({ length: 20 }, (_, i) => [
      x0 + ((x1 - x0) * i) / 20,
      (y0 + y1) / 2,
    ]);
    expect(pixelsAt(bytes, 0, probe).every(isWhite)).toBe(true);
    expect(inspectPdf(bytes).pageCount).toBe(6);
  });
});
