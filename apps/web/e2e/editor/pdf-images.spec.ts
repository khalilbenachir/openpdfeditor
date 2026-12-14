import { expect, test, type Page } from '@playwright/test';
import {
  dragOn as drag,
  download,
  fixture,
  inspectPdf,
  isRed,
  isWhite,
  openEditor,
  pixelsAt,
  showProperties,
  tool,
} from './helpers';

/**
 * gen-images-handmade.pdf (595 × 842): image 0 is a 160 × 120 blue-striped picture
 * at [60, 102, 220, 222]; image 3 is cropped to [60, 282, 180, 402]; 7 images in all.
 */
const FILE = 'public/gen-images-handmade.pdf';

async function pickImage(page: Page, index: number) {
  await tool(page, 'Edit text and images').click();
  const button = page.locator(`[data-image="${index}"]`);
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const item = page.locator('[data-item="pdfImage"]').last();
  await expect(item).toHaveAttribute('aria-pressed', 'true');
  return item;
}

const boxes = (bytes: Uint8Array) => inspectPdf(bytes).pages[0]!.imageBoxes;
const near = (box: number[], want: number[], tol = 3) =>
  box.forEach((v, i) => expect(Math.abs(v - want[i]!)).toBeLessThan(tol));

test.describe('images already in the PDF', () => {
  test('moves an image', async ({ page }) => {
    await openEditor(page, FILE);
    await pickImage(page, 0);
    await drag(page, [140, 160], [440, 260]);
    // On screen the editor draws the moved image itself.
    await expect(page.locator('[data-pdf-image="0"]')).toBeVisible();
    const bytes = await download(page);
    near(boxes(bytes)[0]!, [360, 202, 520, 322]);
    expect(isWhite(pixelsAt(bytes, 0, [[140, 160]])[0]!)).toBe(true);
  });

  test('resizes an image', async ({ page }) => {
    await openEditor(page, FILE);
    await pickImage(page, 0);
    await drag(page, [220, 222], [140, 162]);
    near(boxes(await download(page))[0]!, [60, 102, 140, 162]);
  });

  test('rotates an image', async ({ page }) => {
    await openEditor(page, FILE);
    await pickImage(page, 0);
    await showProperties(page);
    await page.getByTestId('properties').getByLabel('Rotation').fill('90');
    // 160 × 120 turned a quarter around its centre (140, 162).
    near(boxes(await download(page))[0]!, [80, 82, 200, 242]);
  });

  test('deletes an image', async ({ page }) => {
    await openEditor(page, FILE);
    const item = await pickImage(page, 0);
    await expect(item).toBeFocused();
    await page.keyboard.press('Delete');
    const bytes = await download(page);
    expect(boxes(bytes)).toHaveLength(6);
    expect(isWhite(pixelsAt(bytes, 0, [[140, 160]])[0]!)).toBe(true);
  });

  test('replaces an image', async ({ page }) => {
    await openEditor(page, FILE);
    await pickImage(page, 0);
    await showProperties(page);
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('properties').getByRole('button', { name: 'Replace image' }).click();
    await (await chooser).setFiles(fixture('red-40x20.png'));
    await expect(page.locator('[data-pdf-image="0"]')).toBeVisible();
    const bytes = await download(page);
    expect(boxes(bytes)).toHaveLength(7);
    // Same width and centre, the new picture's shape (2:1).
    near(boxes(bytes)[0]!, [60, 122, 220, 202]);
    expect(isRed(pixelsAt(bytes, 0, [[140, 162]])[0]!)).toBe(true);
  });

  test('moves a cropped image with its crop', async ({ page }) => {
    await openEditor(page, FILE);
    await pickImage(page, 3);
    await drag(page, [120, 342], [420, 442]);
    const bytes = await download(page);
    expect(boxes(bytes)).toHaveLength(7);
    // The visible part moved; the cropped part did not appear.
    expect(isWhite(pixelsAt(bytes, 0, [[380, 420]])[0]!)).toBe(false);
    expect(isWhite(pixelsAt(bytes, 0, [[540, 420]])[0]!)).toBe(true);
    expect(isWhite(pixelsAt(bytes, 0, [[120, 342]])[0]!)).toBe(true);
  });
});
