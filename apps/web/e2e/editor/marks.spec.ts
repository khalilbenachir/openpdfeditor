import { expect, test } from '@playwright/test';
import { downloadAndInspect, dragOn, lineWith, openEditor, original, tool } from './helpers';

test.describe('marks on existing text', () => {
  for (const [name, type] of [
    ['Highlight text', 'Highlight'],
    ['Underline text', 'Underline'],
    ['Strike out text', 'StrikeOut'],
  ] as const) {
    test(`${name.toLowerCase()} adds a ${type} annotation over the words`, async ({ page }) => {
      const title = lineWith(original(), 0, 'Request for Taxpayer');
      const [x0, y0, x1, y1] = title.bbox;
      const mid = (y0 + y1) / 2;
      await openEditor(page);
      await tool(page, name).click();
      await dragOn(page, [x0 + 1, mid], [x1 - 1, mid]);
      await expect(page.locator('[data-item="mark"]')).toHaveCount(1);
      const pdf = await downloadAndInspect(page);
      const annots = pdf.pages[0]!.annotations.filter((a) => a.type === type);
      expect(annots).toHaveLength(1);
      const [ax0, ay0, ax1, ay1] = annots[0]!.rect;
      expect(ax0).toBeLessThan(x0 + 10);
      expect(ax1).toBeGreaterThan(x1 - 10);
      expect(ay0).toBeLessThan(mid);
      expect(ay1).toBeGreaterThan(mid);
    });
  }
});
