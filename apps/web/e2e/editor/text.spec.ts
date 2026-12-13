import { expect, test } from '@playwright/test';
import {
  addText,
  download,
  downloadAndInspect,
  inspectPdf,
  lineWith,
  openEditor,
  showProperties,
} from './helpers';

test.describe('add text', () => {
  test('adds text where the user clicked', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Hello from the editor', 100, 300);
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);
    const pdf = await downloadAndInspect(page);
    expect(pdf.pageCount).toBe(6);
    const line = lineWith(pdf, 0, 'Hello from the editor');
    expect(line.bbox[0]).toBeGreaterThan(95);
    expect(line.bbox[0]).toBeLessThan(110);
    expect(line.bbox[1]).toBeGreaterThan(285);
    expect(line.bbox[3]).toBeLessThan(320);
  });

  test('keeps several lines', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'First line\nSecond line');
    const pdf = await downloadAndInspect(page);
    const a = lineWith(pdf, 0, 'First line');
    const b = lineWith(pdf, 0, 'Second line');
    expect(b.bbox[1]).toBeGreaterThan(a.bbox[1] + 10);
  });

  test('applies font, size, bold and italic', async ({ page, isMobile }) => {
    await openEditor(page);
    await addText(page, 'Styled words');
    await showProperties(page);
    const panel = page.getByTestId('properties');
    await panel.getByLabel('Font').selectOption('serif');
    await panel.getByLabel('Size').fill('24');
    await panel.getByRole('button', { name: 'Bold' }).click();
    await panel.getByRole('button', { name: 'Italic' }).click();
    if (isMobile) await page.getByRole('button', { name: 'Properties' }).click();
    const pdf = await downloadAndInspect(page);
    const line = lineWith(pdf, 0, 'Styled words');
    expect(line.fonts.join(' ')).toMatch(/Serif-BoldItal/);
    expect(line.size).toBeCloseTo(24, 0);
  });

  test('writes in the handwriting font', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Signed');
    await showProperties(page);
    await page.getByTestId('properties').getByLabel('Font').selectOption('handwriting');
    const pdf = inspectPdf(await download(page));
    const line = pdf.pages[0]!.lines.find((l) => l.text.replace(/\s/g, '').includes('Signed'))!;
    expect(line.fonts.join(' ')).toMatch(/Caveat/);
  });

  test('centres text in its box', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Centre', 100, 300);
    await showProperties(page);
    await page.getByTestId('properties').getByRole('button', { name: 'Centre' }).click();
    const pdf = await downloadAndInspect(page);
    const line = lineWith(pdf, 0, 'Centre');
    // The box is 220 pt wide from x = 100, so the middle of the text sits near 210.
    expect((line.bbox[0] + line.bbox[2]) / 2).toBeCloseTo(210, -1);
  });

  test('a text box left empty is dropped', async ({ page }) => {
    await openEditor(page);
    await addText(page, '');
    await expect(page.locator('[data-item="text"]')).toHaveCount(0);
  });
});
