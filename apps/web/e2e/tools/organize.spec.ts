import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  addFiles,
  corpusPath,
  inspectPdf,
  numberedPdf,
  openTool,
  pageTexts,
  runAndDownload,
} from './helpers';

test.describe('organize', () => {
  test('reorders, rotates, deletes and adds a blank page', async ({ page }) => {
    await openTool(page, 'organize-pdf', 'Choose a PDF');
    await addFiles(page, [numberedPdf(4)]);
    const grid = page.getByTestId('page-grid');
    await expect(grid.locator('li')).toHaveCount(4);
    await expect(grid.locator('li').first().locator('[data-rendered="true"]')).toBeVisible();
    await page.getByRole('button', { name: 'Move page 3 earlier' }).click(); // 1 3 2 4
    await page.getByRole('button', { name: 'Rotate page 1 right' }).click();
    await page.getByRole('button', { name: 'Rotate page 2 left' }).click();
    await page.getByRole('button', { name: 'Delete page 4' }).click(); // 1 3 2
    await page.getByRole('button', { name: 'Add blank page' }).click(); // 1 3 2 blank
    await expect(grid.locator('li').nth(1)).toHaveAttribute('data-source', '3');
    await expect(page.getByText('4 pages', { exact: true })).toBeVisible();
    const { name, bytes } = await runAndDownload(page, 'Save changes');
    expect(name).toBe('numbered-organized.pdf');
    const info = inspectPdf(bytes);
    expect(pageTexts(bytes)).toEqual(['Page 1', 'Page 3', 'Page 2', '']);
    expect(info.pages.map((p) => p.rotation)).toEqual([90, 270, 0, 0]);
    expect(info.pages[3]!.width).toBe(595);
  });

  test('rotates all pages and resets', async ({ page }) => {
    await openTool(page, 'organize-pdf', 'Choose a PDF');
    await addFiles(page, ['public/gen-rotated-page.pdf']);
    const file = new Uint8Array(readFileSync(corpusPath('public/gen-rotated-page.pdf')));
    const before = inspectPdf(file).pages[0]!.rotation;
    await page.getByRole('button', { name: 'Delete page 1' }).click();
    await expect(page.getByText('Keep at least one page.')).toBeVisible();
    await page.getByRole('button', { name: 'Reset' }).click();
    await page.getByRole('button', { name: 'Rotate all right' }).click();
    await page.getByRole('button', { name: 'Rotate all right' }).click();
    const { bytes } = await runAndDownload(page, 'Save changes');
    expect(inspectPdf(bytes).pages[0]!.rotation).toBe((before + 180) % 360);
  });
});
