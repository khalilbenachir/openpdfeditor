import { expect, test, type Page } from '@playwright/test';
import {
  addText,
  at,
  download,
  downloadAndInspect,
  dragOn,
  inspectPdf,
  isRed,
  lineWith,
  openEditor,
  pixelsAt,
  setColor,
  showProperties,
  tool,
} from './helpers';

const scaleOf = async (page: Page) =>
  Number(await page.getByTestId('page-list').getAttribute('data-scale'));

async function dragItem(page: Page, id: string, dx: number, dy: number) {
  const el = page.locator(`[data-item-id="${id}"]`);
  const box = (await el.boundingBox())!;
  const s = await scaleOf(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx * s, y + dy * s, { steps: 6 });
  await page.mouse.up();
}

const textIds = (page: Page) =>
  page
    .locator('[data-item="text"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id')!));

test.describe('select and arrange', () => {
  test('moves an item by dragging', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Move me', 100, 300);
    const [id] = await textIds(page);
    await dragItem(page, id!, 100, 50);
    const line = lineWith(await downloadAndInspect(page), 0, 'Move me');
    expect(line.bbox[0]).toBeGreaterThan(195);
    expect(line.bbox[0]).toBeLessThan(210);
    expect(line.bbox[1]).toBeGreaterThan(335);
  });

  test('resizes a shape with its corner handle', async ({ page }) => {
    await openEditor(page);
    await setColor(page, '#e01010');
    await tool(page, 'Rectangle').click();
    await dragOn(page, [100, 250], [150, 280]);
    const handle = page.locator('[data-handle="se"]');
    const hb = (await handle.boundingBox())!;
    const end = await at(page, 250, 330);
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
    const bytes = await download(page);
    const right: [number, number][] = [249, 250, 251].map((x) => [x, 300]);
    expect(pixelsAt(bytes, 0, right).some(isRed)).toBe(true);
  });

  test('selects several items and aligns them', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Alpha', 100, 300);
    await addText(page, 'Beta', 160, 340);
    const [a, b] = await textIds(page);
    await page.locator(`[data-item-id="${a}"]`).click();
    await page.locator(`[data-item-id="${b}"]`).click({ modifiers: ['Shift'] });
    await showProperties(page);
    await expect(page.getByTestId('properties')).toContainText('2 items selected');
    await page.getByTestId('properties').getByRole('button', { name: 'Left', exact: true }).click();
    const pdf = await downloadAndInspect(page);
    expect(lineWith(pdf, 0, 'Beta').bbox[0]).toBeCloseTo(lineWith(pdf, 0, 'Alpha').bbox[0], 0);
  });

  test('copies, pastes, nudges and deletes with the keyboard', async ({ page }) => {
    await openEditor(page);
    await addText(page, 'Copy me', 100, 300);
    const [id] = await textIds(page);
    await page.locator(`[data-item-id="${id}"]`).click();
    await page.keyboard.press('ControlOrMeta+c');
    await page.keyboard.press('ControlOrMeta+v');
    await expect(page.locator('[data-item="text"]')).toHaveCount(2);
    // The copy is selected: nudge it 50 pt right, then delete the original.
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
    // Click the part of the original that the moved copy does not cover.
    await page.locator(`[data-item-id="${id}"]`).click({ position: { x: 6, y: 6 } });
    await page.keyboard.press('Delete');
    await expect(page.locator('[data-item="text"]')).toHaveCount(1);
    const line = lineWith(await downloadAndInspect(page), 0, 'Copy me');
    expect(line.bbox[0]).toBeGreaterThan(155);
  });

  test('sends an item to the back', async ({ page }) => {
    await openEditor(page);
    await showProperties(page);
    const panel = page.getByTestId('properties');
    await panel.getByLabel('Fill', { exact: true }).check();
    await panel.getByLabel('Fill colour').fill('#e01010');
    await tool(page, 'Rectangle').click();
    await dragOn(page, [360, 650], [460, 700]);
    await tool(page, 'Whiteout').click();
    await dragOn(page, [380, 660], [440, 690]);
    // Whiteout on top: white in the middle.
    await showProperties(page);
    await panel.getByRole('button', { name: 'To back' }).click();
    const bytes = await download(page);
    expect(isRed(pixelsAt(bytes, 0, [[410, 675]])[0]!)).toBe(true);
    expect(inspectPdf(bytes).pageCount).toBe(6);
  });
});
