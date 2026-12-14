import { expect, test } from '@playwright/test';
import { download, inspectPdf, openEditor, original, showProperties } from './helpers';

test.describe('fill a form', () => {
  const fields = () => original().fields;

  test('fills text fields and check boxes', async ({ page }) => {
    await openEditor(page);
    const text = fields().find((f) => f.type === 'text' && f.page === 0)!;
    const box = fields().find((f) => f.type === 'checkbox' && f.page === 0)!;
    const input = page.locator(`[data-field="${text.name}"]`);
    await input.scrollIntoViewIfNeeded();
    await input.fill('Ada Lovelace');
    const check = page.locator(`[data-field="${box.name}"]`).first();
    await check.scrollIntoViewIfNeeded();
    await check.check();
    const out = inspectPdf(await download(page)).fields;
    expect(out.find((f) => f.name === text.name)!.value).toBe('Ada Lovelace');
    expect(out.find((f) => f.name === box.name)!.value).not.toBe('Off');
  });

  test('flattens the filled form', async ({ page }) => {
    await openEditor(page);
    const text = fields().find((f) => f.type === 'text' && f.page === 0)!;
    const input = page.locator(`[data-field="${text.name}"]`);
    await input.scrollIntoViewIfNeeded();
    await input.fill('Grace Hopper');
    await page.keyboard.press('Escape');
    await showProperties(page);
    await page.getByLabel('Flatten the form when downloading').check();
    const out = inspectPdf(await download(page));
    expect(out.fields).toEqual([]);
    expect(out.pages[0]!.text).toContain('Grace Hopper');
  });
});
