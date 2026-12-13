import { expect, test } from '@playwright/test';
import { corpusPath } from '../helpers/pdf';
import { addText, downloadAndInspect, openEditor } from './helpers';

test.describe('autosave', () => {
  test('a reload keeps the draft', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Saved on the device', 100, 300);
    // Autosave runs shortly after each change.
    await page.waitForTimeout(800);
    await page.reload();
    await page.getByRole('button', { name: 'Continue with irs-w9-form.pdf' }).click();
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);
    const pdf = await downloadAndInspect(page);
    expect(pdf.pages[0]!.text).toContain('Saved on the device');
  });

  test('opening the same file again offers to restore', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Draft text', 100, 300);
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Open another file' }).click();
    await page.getByTestId('file-input').setInputFiles(corpusPath('public/irs-w9-form.pdf'));
    await expect(page.getByRole('heading', { name: 'Restore your changes?' })).toBeVisible();
    await page.getByRole('button', { name: 'Restore changes' }).click();
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);

    await page.getByRole('button', { name: 'Open another file' }).click();
    await page.getByTestId('file-input').setInputFiles(corpusPath('public/irs-w9-form.pdf'));
    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    await expect(page.locator('[data-item="text"]')).toHaveCount(0);
  });
});
