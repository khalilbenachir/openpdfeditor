import { expect, test, type Page } from '@playwright/test';
import {
  download,
  downloadAndInspect,
  fixture,
  inspectPdf,
  openEditor,
  original,
  tool,
} from './helpers';

async function drawOnPad(page: Page) {
  const pad = (await page.getByTestId('signature-pad').boundingBox())!;
  await page.mouse.move(pad.x + 40, pad.y + pad.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(pad.x + 40 + i * 25, pad.y + pad.height * (0.6 + 0.25 * Math.sin(i)));
  }
  await page.mouse.up();
}

test.describe('sign', () => {
  test('draws a signature', async ({ page }) => {
    await openEditor(page);
    await tool(page, 'Sign').click();
    await expect(page.getByRole('heading', { name: 'Add your signature' })).toBeVisible();
    await drawOnPad(page);
    await page.getByRole('button', { name: 'Place on page' }).click();
    await expect(page.locator('[data-item="ink"]')).toHaveCount(1);
    const bytes = await download(page);
    expect(inspectPdf(bytes).pageCount).toBe(6);
  });

  test('types a signature in handwriting', async ({ page }) => {
    await openEditor(page);
    await tool(page, 'Sign').click();
    await page.getByRole('tab', { name: 'Type' }).click();
    await page.getByLabel('Your name', { exact: true }).fill('Ada Lovelace');
    await page.getByRole('button', { name: 'Place on page' }).click();
    const pdf = await downloadAndInspect(page);
    const line = pdf.pages[0]!.lines.find((l) =>
      l.text.replace(/\s/g, '').includes('AdaLovelace'),
    )!;
    expect(line.fonts.join(' ')).toMatch(/Caveat/);
  });

  test('uploads a photo of a signature', async ({ page }) => {
    await openEditor(page);
    await tool(page, 'Sign').click();
    await page.getByRole('tab', { name: 'Upload' }).click();
    await page.getByTestId('signature-upload').setInputFiles(fixture('signature-photo.png'));
    await expect(page.locator('[data-item="image"]')).toHaveCount(1);
    const pdf = await downloadAndInspect(page);
    expect(pdf.pages[0]!.images).toBe(original().pages[0]!.images + 1);
  });

  test('adds initials and reuses a saved signature', async ({ page }) => {
    await openEditor(page);
    await tool(page, 'Initials').click();
    await expect(page.getByRole('heading', { name: 'Add your initials' })).toBeVisible();
    await page.getByRole('tab', { name: 'Type' }).click();
    await page.getByLabel('Your initials', { exact: true }).fill('AL');
    await page.getByRole('button', { name: 'Place on page' }).click();
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);

    // It was saved on this device: the next time it is one click.
    await tool(page, 'Initials').click();
    await page.getByRole('button', { name: 'Use this saved signature' }).click();
    await expect(page.locator('[data-item="text"]')).toHaveCount(2);
  });
});
