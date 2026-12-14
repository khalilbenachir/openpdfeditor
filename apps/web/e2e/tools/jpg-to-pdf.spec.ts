import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { addFiles, inspectPdf, jpg, openTool, runAndDownload } from './helpers';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test.describe('JPG to PDF', () => {
  test('one page per picture, sized to the picture, in the chosen order', async ({ page }) => {
    await openTool(page, 'jpg-to-pdf', 'Choose images');
    await addFiles(page, [jpg(400, 200, 'wide.jpg'), fixture('red-40x20.png')]);
    await expect(page.getByTestId('file-list').locator('li')).toHaveCount(2);
    await page.getByRole('button', { name: 'Move red-40x20.png up' }).click();
    const { name, bytes } = await runAndDownload(page, 'Convert to PDF');
    expect(name).toBe('images.pdf');
    const info = inspectPdf(bytes);
    expect(info.pageCount).toBe(2);
    expect(info.pages.map((p) => p.images)).toEqual([1, 1]);
    // 96 pixels per inch when the file gives none: 40 × 20 px = 30 × 15 pt.
    expect([info.pages[0]!.width, info.pages[0]!.height]).toEqual([30, 15]);
    expect([info.pages[1]!.width, info.pages[1]!.height]).toEqual([300, 150]);
  });

  test('A4 with margins, automatic orientation', async ({ page }) => {
    await openTool(page, 'jpg-to-pdf', 'Choose images');
    await addFiles(page, [jpg(400, 200, 'wide.jpg')]);
    await page.getByLabel('A4').check();
    await page.getByLabel('Large').check();
    const { name, bytes } = await runAndDownload(page, 'Convert to PDF');
    expect(name).toBe('wide.pdf');
    const p = inspectPdf(bytes).pages[0]!;
    expect([Math.round(p.width), Math.round(p.height)]).toEqual([842, 595]);
    const [x0, , x1] = p.imageBoxes[0]!;
    expect(x0).toBeCloseTo(50, 0);
    expect(x1).toBeCloseTo(842 - 50, 0);
  });

  test('US Letter in portrait, no margin', async ({ page }) => {
    await openTool(page, 'jpg-to-pdf', 'Choose images');
    await addFiles(page, [jpg(400, 200, 'wide.jpg')]);
    await page.getByLabel('US Letter').check();
    await page.getByLabel('Portrait').check();
    const { bytes } = await runAndDownload(page, 'Convert to PDF');
    const p = inspectPdf(bytes).pages[0]!;
    expect([p.width, p.height]).toEqual([612, 792]);
    const [x0, y0, x1, y1] = p.imageBoxes[0]!;
    expect([Math.round(x0), Math.round(x1)]).toEqual([0, 612]);
    expect(Math.round((y0 + y1) / 2)).toBe(396);
  });

  test('refuses files that are not images', async ({ page }) => {
    await openTool(page, 'jpg-to-pdf', 'Choose images');
    await addFiles(page, [fixture('not-an-image.heic')]);
    await expect(page.getByText('not-an-image.heic is not an image')).toBeVisible();
  });
});
