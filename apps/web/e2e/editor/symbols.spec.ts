import { expect, test } from '@playwright/test';
import {
  clickAt,
  download,
  downloadAndInspect,
  isRed,
  openEditor,
  pixelsAt,
  setColor,
  tool,
} from './helpers';

test.describe('symbols and date', () => {
  for (const name of ['Check mark', 'Cross', 'Dot'] as const) {
    test(`adds a ${name.toLowerCase()}`, async ({ page }) => {
      await openEditor(page);
      await setColor(page, '#e01010');
      await tool(page, name).click();
      await clickAt(page, 400, 680);
      await expect(page.locator('[data-item="symbol"]')).toHaveCount(1);
      const bytes = await download(page);
      const probe: [number, number][] = [];
      for (let dx = -6; dx <= 6; dx += 2)
        for (let dy = -6; dy <= 6; dy += 2) probe.push([400 + dx, 680 + dy]);
      expect(pixelsAt(bytes, 0, probe).some(isRed)).toBe(true);
    });
  }

  test('adds today’s date as text', async ({ page }) => {
    await openEditor(page);
    await tool(page, 'Date').click();
    await clickAt(page, 380, 700);
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);
    const today = new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date());
    const pdf = await downloadAndInspect(page);
    expect(pdf.pages[0]!.text).toContain(today);
  });
});
