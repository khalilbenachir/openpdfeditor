import { expect, test } from '@playwright/test';
import { addText, downloadAndInspect, dragOn, openEditor, tool } from './helpers';

test.describe('undo and redo', () => {
  test('with the buttons', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Keep this', 100, 300);
    await tool(page, 'Rectangle').click();
    await dragOn(page, [100, 400], [200, 450]);
    await expect(page.locator('[data-item="shape"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('[data-item="shape"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('[data-item="text"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);
    const pdf = await downloadAndInspect(page);
    expect(pdf.pages[0]!.text).toContain('Keep this');
  });

  test('with the keyboard', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Shortcut', 100, 300);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.locator('[data-item="text"]')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+y');
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);
  });

  test('undoes a page deletion', async ({ page }) => {
    await openEditor(page);
    const thumbs = page.getByTestId('thumbnails');
    if (!(await thumbs.isVisible()))
      await page.getByRole('button', { name: 'Show or hide page thumbnails' }).click();
    await page.getByRole('button', { name: 'Delete page 2' }).click();
    await expect(page.getByTestId('page-count')).toHaveText('of 5');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('page-count')).toHaveText('of 6');
  });
});
