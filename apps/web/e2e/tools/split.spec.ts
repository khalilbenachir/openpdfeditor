import { expect, test, type Page } from '@playwright/test';
import {
  addFiles,
  inspectPdf,
  numberedPdf,
  openTool,
  pageTexts,
  runAndDownload,
  unzip,
} from './helpers';

async function open(page: Page, pages = 6) {
  await openTool(page, 'split-pdf', 'Choose a PDF');
  await addFiles(page, [numberedPdf(pages)]);
  await expect(page.getByText(`The file has ${pages} pages.`)).toBeVisible();
}

test.describe('split', () => {
  test('by ranges: one file per range', async ({ page }) => {
    await open(page);
    await page.getByLabel('Pages', { exact: true }).fill('1-2, 5, 6-');
    const { name, bytes } = await runAndDownload(page, 'Split PDF');
    expect(name).toBe('numbered-split.zip');
    const files = unzip(bytes);
    expect(files.map((f) => f.name)).toEqual([
      'numbered-1-2.pdf',
      'numbered-5.pdf',
      'numbered-6.pdf',
    ]);
    expect(files.map((f) => pageTexts(f.bytes))).toEqual([
      ['Page 1', 'Page 2'],
      ['Page 5'],
      ['Page 6'],
    ]);
    await expect(page.getByTestId('result-summary')).toHaveText('3 files');
  });

  test('by ranges merged into one PDF', async ({ page }) => {
    await open(page);
    await page.getByLabel('Pages', { exact: true }).fill('4-5, 1');
    await page.getByLabel('Put all ranges in one PDF').check();
    const { name, bytes } = await runAndDownload(page, 'Split PDF');
    expect(name).toBe('numbered-extract.pdf');
    expect(pageTexts(bytes)).toEqual(['Page 4', 'Page 5', 'Page 1']);
  });

  test('rejects ranges outside the file', async ({ page }) => {
    await open(page);
    await page.getByLabel('Pages', { exact: true }).fill('5-9');
    await expect(page.getByText('Enter page ranges that are inside the file')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Split PDF' })).toBeDisabled();
  });

  test('every few pages', async ({ page }) => {
    await open(page, 5);
    await page.getByLabel('Every few pages').check();
    await page.getByLabel('Pages per file').fill('2');
    const files = unzip((await runAndDownload(page, 'Split PDF')).bytes);
    expect(files.map((f) => pageTexts(f.bytes))).toEqual([
      ['Page 1', 'Page 2'],
      ['Page 3', 'Page 4'],
      ['Page 5'],
    ]);
  });

  test('by file size', async ({ page }) => {
    await openTool(page, 'split-pdf', 'Choose a PDF');
    await addFiles(page, ['public/irs-w9-form.pdf']);
    await page.getByLabel('By file size').check();
    await page.getByLabel('Largest file size (MB)').fill('0.04');
    const files = unzip((await runAndDownload(page, 'Split PDF')).bytes);
    expect(files.length).toBeGreaterThan(1);
    const counts = files.map((f) => inspectPdf(f.bytes).pageCount);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(6);
    for (const f of files) {
      // A single page may be larger than the limit; every file with more pages fits.
      if (inspectPdf(f.bytes).pageCount > 1) expect(f.bytes.length).toBeLessThanOrEqual(40_000);
    }
    // Pages stay in order: the first file starts with the form's first page.
    expect(inspectPdf(files[0]!.bytes).pages[0]!.text).toContain('Request for Taxpayer');
  });
});
