import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pixelsAt } from '@ope/pdf-ops';
import { corpusPath, download, inspectPdf, openPdf } from '../helpers/pdf';

export { download, inspectPdf };

/** Open a corpus file in the editor (and start from a clean draft store). */
export async function openEditor(page: Page, file = 'public/irs-w9-form.pdf') {
  await page.goto('/en/edit-pdf');
  await openPdf(page, file);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
}

export const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true });

/** Screen position of a point given in PDF page points (top-left origin) on page key `p0`, `p1`… */
export async function at(page: Page, x: number, y: number, key = 'p0') {
  const list = page.getByTestId('page-list');
  const scale = Number(await list.getAttribute('data-scale'));
  const view = (await list.boundingBox())!;
  let box = (await page.getByTestId(`surface-${key}`).boundingBox())!;
  const py = box.y + y * scale;
  // Scroll the point into the middle of the view when it is off screen.
  if (py < view.y + 20 || py > view.y + view.height - 20) {
    const dy = py - (view.y + view.height / 2);
    await list.evaluate((el, d) => (el.scrollTop += d), dy);
    await expect
      .poll(async () => (await page.getByTestId(`surface-${key}`).boundingBox())!.y)
      .not.toBe(box.y);
    box = (await page.getByTestId(`surface-${key}`).boundingBox())!;
  }
  return { x: box.x + x * scale, y: box.y + y * scale };
}

export async function clickAt(page: Page, x: number, y: number, key = 'p0') {
  const p = await at(page, x, y, key);
  await page.mouse.click(p.x, p.y);
}

export async function dragOn(
  page: Page,
  from: [number, number],
  to: [number, number],
  key = 'p0',
  steps = 8,
) {
  // Scroll once for the middle of the drag, then read both ends.
  await at(page, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, key);
  const a = await at(page, from[0], from[1], key);
  const b = await at(page, to[0], to[1], key);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

/** Add a text box at a point and type into it. */
export async function addText(page: Page, text: string, x = 100, y = 300) {
  await tool(page, 'Add text').click();
  await clickAt(page, x, y);
  const input = page.getByRole('textbox', { name: 'Text', exact: true });
  await expect(input).toBeFocused();
  await input.fill(text);
  await input.press('Escape');
}

/** Download, read the PDF back, and return the inspection. */
export async function downloadAndInspect(page: Page) {
  return inspectPdf(await download(page));
}

export const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

/** The original corpus file, inspected, for comparing before and after. */
export const original = (file = 'public/irs-w9-form.pdf') =>
  inspectPdf(new Uint8Array(readFileSync(corpusPath(file))));

/** The PDF line that contains `needle`, with its box in page points. */
export function lineWith(report: ReturnType<typeof inspectPdf>, page: number, needle: string) {
  const line = report.pages[page]!.lines.find((l) => l.text.includes(needle));
  if (!line) throw new Error(`no line with ${needle}`);
  return line;
}

export { pixelsAt };
export const isRed = ([r, g, b]: [number, number, number]) => r > 150 && g < 110 && b < 110;
export const isWhite = ([r, g, b]: [number, number, number]) => r > 240 && g > 240 && b > 240;

/** Set the colour for new items (or the selection) in the properties panel. */
export async function setColor(page: Page, hex: string) {
  await showProperties(page);
  await page.getByTestId('properties').getByLabel('Colour', { exact: true }).fill(hex);
}

/** On phones the properties panel is a sheet opened from the top bar. */
export async function showProperties(page: Page) {
  const panel = page.getByTestId('properties');
  if (!(await panel.isVisible())) await page.getByRole('button', { name: 'Properties' }).click();
  await expect(panel).toBeVisible();
}
