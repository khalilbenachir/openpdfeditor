import { expect, test } from '@playwright/test';
import { clickAt, download, inspectPdf, openEditor, tool } from './helpers';

test.describe('sticky notes', () => {
  test('adds a comment as a PDF note', async ({ page }) => {
    await openEditor(page);
    await tool(page, 'Sticky note').click();
    await clickAt(page, 300, 300);
    const input = page.getByTestId('page-list').getByRole('textbox', { name: 'Comment' });
    await expect(input).toBeFocused();
    await input.fill('Please check line 2');
    await input.press('Escape');
    await expect(page.locator('[data-item="note"]')).toHaveCount(1);
    const note = inspectPdf(await download(page)).pages[0]!.annotations.find(
      (a) => a.type === 'Text',
    )!;
    expect(note.contents).toBe('Please check line 2');
    expect(Math.abs(note.rect[0] - 290)).toBeLessThan(3);
  });
});

test('icon buttons show their name on hover', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no hover');
  await openEditor(page);
  await tool(page, 'Whiteout').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Whiteout');
  await page.getByRole('button', { name: 'Undo' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Undo');
});
