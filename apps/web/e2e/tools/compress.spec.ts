import { expect, test, type Page } from '@playwright/test';
import { addFiles, inspectPdf, openTool, photoPdf, runAndDownload } from './helpers';

const source = photoPdf();
const original = new Uint8Array((source as { buffer: Buffer }).buffer);

async function compress(page: Page, level: string) {
  await openTool(page, 'compress-pdf', 'Choose a PDF');
  await addFiles(page, [source]);
  await page.getByRole('radio', { name: new RegExp(`^${level}`) }).check();
  return runAndDownload(page, 'Compress PDF');
}

test.describe('compress', () => {
  test('recommended makes the file much smaller and keeps the page', async ({ page }) => {
    const { name, bytes } = await compress(page, 'Recommended');
    expect(name).toBe('photo-compressed.pdf');
    expect(bytes.length).toBeLessThan(original.length / 4);
    const a = inspectPdf(original);
    const b = inspectPdf(bytes);
    expect(b.pageCount).toBe(a.pageCount);
    expect(b.pages[0]!.images).toBe(a.pages[0]!.images);
    expect(b.pages[0]!.imageBoxes).toEqual(a.pages[0]!.imageBoxes);
    await expect(page.getByTestId('result-summary')).toContainText('% smaller');
  });

  test('extreme is smaller still', async ({ page }) => {
    const { bytes } = await compress(page, 'Extreme');
    // Recommended gives about 1/10 of this noisy photo; extreme less than half of that.
    expect(bytes.length).toBeLessThan(original.length / 10);
    expect(inspectPdf(bytes).pages[0]!.images).toBe(1);
  });

  test('low keeps the pictures as they are', async ({ page }) => {
    const { bytes } = await compress(page, 'Low');
    expect(bytes.length).toBeLessThanOrEqual(original.length);
    expect(inspectPdf(bytes).pages[0]!.images).toBe(1);
  });
});
