import { expect, test } from '@playwright/test';
import {
  addFiles,
  inspectPdf,
  corpusPath,
  jpgSize,
  numberedPdf,
  openTool,
  runAndDownload,
  unzip,
} from './helpers';
import { readFileSync } from 'node:fs';

test.describe('PDF to JPG', () => {
  test('pages as JPG at normal quality', async ({ page }) => {
    await openTool(page, 'pdf-to-jpg', 'Choose a PDF');
    await addFiles(page, ['public/irs-w9-form.pdf']);
    const { name, bytes } = await runAndDownload(page, 'Convert to JPG');
    expect(name).toBe('irs-w9-form-jpg.zip');
    const files = unzip(bytes);
    expect(files.map((f) => f.name)).toEqual(
      [1, 2, 3, 4, 5, 6].map((n) => `irs-w9-form-page-${n}.jpg`),
    );
    // US Letter at 150 dpi.
    for (const f of files) expect(jpgSize(f.bytes)).toEqual([1275, 1650]);
  });

  test('high quality, one page gives one JPG', async ({ page }) => {
    await openTool(page, 'pdf-to-jpg', 'Choose a PDF');
    await addFiles(page, [numberedPdf(1)]);
    await page.getByLabel('High').check();
    const { name, bytes } = await runAndDownload(page, 'Convert to JPG');
    expect(name).toBe('numbered-page-1.jpg');
    // 595 × 842 points at 300 dpi (MuPDF rounds up).
    expect(jpgSize(bytes)).toEqual([2480, 3509]);
  });

  test('saves the pictures inside the PDF', async ({ page }) => {
    const file = 'public/gen-product-catalogue.pdf';
    const drawn = inspectPdf(new Uint8Array(readFileSync(corpusPath(file)))).pages.reduce(
      (n, p) => n + p.images,
      0,
    );
    await openTool(page, 'pdf-to-jpg', 'Choose a PDF');
    await addFiles(page, [file]);
    await page.getByLabel('Pictures in the PDF').check();
    const { bytes } = await runAndDownload(page, 'Convert to JPG');
    const files = unzip(bytes);
    expect(files.length).toBeGreaterThan(1);
    expect(files.length).toBeLessThanOrEqual(drawn);
    for (const f of files) {
      expect(f.name).toMatch(/^gen-product-catalogue-image-\d+\.jpg$/);
      expect(jpgSize(f.bytes)[0]).toBeGreaterThan(0);
    }
  });

  test('explains when there are no pictures', async ({ page }) => {
    await openTool(page, 'pdf-to-jpg', 'Choose a PDF');
    await addFiles(page, [numberedPdf(1)]);
    await page.getByLabel('Pictures in the PDF').check();
    await page.getByRole('button', { name: 'Convert to JPG' }).click();
    await expect(page.getByText('This PDF has no pictures to save.')).toBeVisible();
  });
});
