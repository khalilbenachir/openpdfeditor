import { expect, test, type Page } from '@playwright/test';
import { downloadAndInspect, openEditor, original } from './helpers';

async function showPages(page: Page) {
  const panel = page.getByTestId('thumbnails');
  if (!(await panel.isVisible()))
    await page.getByRole('button', { name: 'Show or hide page thumbnails' }).click();
  await expect(panel).toBeVisible();
}

const start = (text: string) => text.slice(0, 40);

test.describe('pages', () => {
  test('adds a blank page after the current one', async ({ page }) => {
    await openEditor(page);
    await showPages(page);
    await page.getByRole('button', { name: 'Add blank page' }).click();
    await expect(page.getByTestId('page-count')).toHaveText('of 7');
    const pdf = await downloadAndInspect(page);
    expect(pdf.pageCount).toBe(7);
    expect(pdf.pages[1]!.text.trim()).toBe('');
    expect(start(pdf.pages[2]!.text)).toBe(start(original().pages[1]!.text));
  });

  test('rotates a page', async ({ page }) => {
    await openEditor(page);
    await showPages(page);
    await page.getByRole('button', { name: 'Rotate page 1' }).click();
    const pdf = await downloadAndInspect(page);
    expect(pdf.pages[0]!.rotation).toBe(90);
  });

  test('deletes a page', async ({ page }) => {
    await openEditor(page);
    await showPages(page);
    await page.getByRole('button', { name: 'Delete page 2' }).click();
    await expect(page.getByTestId('page-count')).toHaveText('of 5');
    const pdf = await downloadAndInspect(page);
    expect(pdf.pageCount).toBe(5);
    expect(start(pdf.pages[1]!.text)).toBe(start(original().pages[2]!.text));
  });

  test('moves a page up', async ({ page }) => {
    await openEditor(page);
    await showPages(page);
    await page.getByRole('button', { name: 'Move page 2 up' }).click();
    const pdf = await downloadAndInspect(page);
    expect(start(pdf.pages[0]!.text)).toBe(start(original().pages[1]!.text));
    expect(start(pdf.pages[1]!.text)).toBe(start(original().pages[0]!.text));
  });
});
