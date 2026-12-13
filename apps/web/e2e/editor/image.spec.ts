import { expect, test } from '@playwright/test';
import {
  download,
  fixture,
  inspectPdf,
  isRed,
  openEditor,
  original,
  pixelsAt,
  tool,
} from './helpers';

test.describe('add image', () => {
  test('adds a PNG to the current page', async ({ page }) => {
    await openEditor(page);
    const before = original().pages[0]!.images;
    const chooser = page.waitForEvent('filechooser');
    await tool(page, 'Add image').click();
    await (await chooser).setFiles(fixture('red-40x20.png'));
    await expect(page.locator('[data-item="image"]')).toHaveCount(1);
    const bytes = await download(page);
    expect(inspectPdf(bytes).pages[0]!.images).toBe(before + 1);
    // Placed in the middle of the page (612 × 792).
    expect(isRed(pixelsAt(bytes, 0, [[306, 396]])[0]!)).toBe(true);
  });

  test('turns other image types into PNG', async ({ page, browserName }) => {
    await openEditor(page);
    // Make a WebP in the browser, where the browser can encode one.
    const webp = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 30;
      c.height = 30;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#dd1111';
      ctx.fillRect(0, 0, 30, 30);
      const url = c.toDataURL('image/webp');
      return url.startsWith('data:image/webp') ? url.split(',')[1]! : null;
    });
    test.skip(!webp, `${browserName} cannot make a WebP to test with`);
    await page
      .getByTestId('image-input')
      .setInputFiles({
        name: 'red.webp',
        mimeType: 'image/webp',
        buffer: Buffer.from(webp!, 'base64'),
      });
    await expect(page.locator('[data-item="image"]')).toHaveCount(1);
    const bytes = await download(page);
    expect(inspectPdf(bytes).pages[0]!.images).toBe(original().pages[0]!.images + 1);
  });

  test('says so when an image cannot be read', async ({ page }) => {
    await openEditor(page);
    await page.getByTestId('image-input').setInputFiles(fixture('not-an-image.heic'));
    await expect(
      page.getByRole('alert').filter({ hasText: 'This image could not be read' }),
    ).toBeVisible();
    await expect(page.locator('[data-item="image"]')).toHaveCount(0);
  });
});
