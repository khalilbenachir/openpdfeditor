import { expect, test } from '@playwright/test';
import { inspectPdf, lineWith, openEditor } from './helpers';

test('keyboard only: add text, move it, download', async ({ page, isMobile, browserName }) => {
  test.skip(isMobile, 'phones have no keyboard');
  await openEditor(page);
  // Tab to the Add text tool. Safari moves to buttons with Option+Tab.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press(tab);
    const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    if (label === 'Add text') break;
  }
  await expect(page.getByRole('button', { name: 'Add text', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const input = page.getByRole('textbox', { name: 'Text', exact: true });
  await expect(input).toBeFocused();
  await page.keyboard.type('Typed with keys');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-item="text"]')).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('ArrowDown');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('ControlOrMeta+s'),
  ]);
  expect(file.suggestedFilename()).toBe('irs-w9-form-edited.pdf');
  const chunks: Buffer[] = [];
  for await (const c of await file.createReadStream()) chunks.push(c as Buffer);
  const line = lineWith(inspectPdf(new Uint8Array(Buffer.concat(chunks))), 0, 'Typed with keys');
  // Created in the middle of the 612 pt wide page, then moved 50 pt right.
  expect(line.bbox[0]).toBeGreaterThan(350);
  expect(line.bbox[0]).toBeLessThan(362);
});
