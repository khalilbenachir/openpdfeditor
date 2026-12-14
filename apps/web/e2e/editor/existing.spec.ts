import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import {
  download,
  downloadAndInspect,
  inspectPdf,
  lineWith,
  openEditor,
  showProperties,
  tool,
} from './helpers';

const compact = (s: string) => s.replace(/\s+/g, '');

/** With the Edit text tool, click the block that starts with `start` and wait for the text box. */
async function editBlock(page: Page, start: string) {
  await tool(page, 'Edit text and images').click();
  const block = page.locator(`[data-block][aria-label^="Edit text: ${start}"]`).first();
  await block.scrollIntoViewIfNeeded();
  await block.click();
  const input = page.getByRole('textbox', { name: 'Text', exact: true });
  await expect(input).toBeFocused();
  return input;
}

async function dragItem(page: Page, id: string, dx: number, dy: number) {
  const scale = Number(await page.getByTestId('page-list').getAttribute('data-scale'));
  const box = (await page.locator(`[data-item-id="${id}"]`).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx * scale, y + dy * scale, { steps: 6 });
  await page.mouse.up();
}

test.describe('edit existing text', () => {
  test('changes a line in place', async ({ page }) => {
    await openEditor(page, 'public/gen-letter-aligned.pdf');
    const input = await editBlock(page, 'To whom it may concern');
    await expect(input).toHaveValue('To whom it may concern');
    await input.fill('To the hiring team');
    await input.press('Escape');
    const pdf = await downloadAndInspect(page);
    expect(pdf.pages[0]!.text).toContain('To the hiring team');
    expect(pdf.pages[0]!.text).not.toContain('To whom it may concern');
    // It stays centred, like the original line.
    const line = lineWith(pdf, 0, 'To the hiring team');
    expect((line.bbox[0] + line.bbox[2]) / 2).toBeCloseTo(pdf.pages[0]!.width / 2, -1);
  });

  test("the edit box matches the page colour and uses the file's own font", async ({ page }) => {
    await openEditor(page, 'public/gen-resume-sidebar.pdf');
    const input = await editBlock(page, 'SKILLS');
    const style = await input.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, font: cs.fontFamily, wrap: cs.whiteSpace };
    });
    // The sidebar is dark blue (#1c3457), not black and not white.
    expect(style.bg).toMatch(/rgb\((2[0-9]|3[0-9]), (4[0-9]|5[0-9]), (8[0-9]|9[0-9])\)/);
    expect(style.font).toContain('ope-pdf-');
    expect(style.wrap).toBe('pre');
    await input.press('End');
    await input.pressSequentially(' AND TOOLS');
    await input.press('Escape');
    const pdf = await downloadAndInspect(page);
    const row = pdf.pages[0]!.lines.filter(
      (l) => l.text.includes('SKILLS') || l.text.includes('TOOLS'),
    );
    expect(row.map((l) => l.text).join('')).toContain('TOOLS');
    expect(row.every((l) => l.fonts.join(' ').includes('Helvetica-Bold'))).toBe(true);
  });

  test('uses fonts embedded by Word (Calibri)', async ({ page }) => {
    await openEditor(page, 'public/nist-sp800-63b-large.pdf');
    const input = await editBlock(page, 'The attached publication');
    await expect
      .poll(() => input.evaluate((el) => getComputedStyle(el).fontFamily))
      .toContain('Calibri');
    await input.press('ControlOrMeta+End');
    await input.pressSequentially(' Added words.');
    await input.press('Escape');
    const pdf = await downloadAndInspect(page);
    const line = pdf.pages[0]!.lines.find((l) => compact(l.text).includes('Addedwords.'))!;
    expect(line.fonts.join(' ')).toContain('Calibri');
  });

  test('moves a block', async ({ page }) => {
    await openEditor(page, 'public/gen-ghostscript-memo.pdf');
    const input = await editBlock(page, 'MEMO');
    await input.press('Escape');
    const item = page.locator('[data-item="existing"]');
    await expect(item).toBeFocused();
    const id = (await item.getAttribute('data-item-id'))!;
    await dragItem(page, id, 200, 30);
    const pdf = await downloadAndInspect(page);
    const memo = lineWith(pdf, 0, 'MEMO');
    expect(memo.bbox[0]).toBeGreaterThan(260);
    expect(pdf.pages[0]!.lines.filter((l) => l.text.includes('MEMO'))).toHaveLength(1);
  });

  test('deletes a block, and undo brings it back', async ({ page }) => {
    await openEditor(page, 'public/gen-ghostscript-memo.pdf');
    const input = await editBlock(page, 'Thank you for your patience');
    await input.press('Escape');
    await page.keyboard.press('Delete');
    let pdf = inspectPdf(await download(page));
    expect(pdf.pages[0]!.text).not.toContain('Thank you for your patience');
    await page.getByRole('button', { name: 'Undo' }).click();
    pdf = inspectPdf(await download(page));
    expect(pdf.pages[0]!.text).toContain('Thank you for your patience');
  });

  test('edits a paragraph in a two-column page', async ({ page }) => {
    await openEditor(page, 'public/gen-two-column-article.pdf');
    const input = await editBlock(page, 'Questions about the new process');
    await input.fill('This paragraph was rewritten in the editor.');
    await input.press('Escape');
    const pdf = await downloadAndInspect(page);
    const text = compact(pdf.pages[0]!.text);
    expect(text).toContain(compact('This paragraph was rewritten in the editor.'));
    // The paragraph in the other column is untouched.
    expect(text).toContain(compact('The committee met on Tuesday'));
  });

  test('edits Arabic text', async ({ page }) => {
    await openEditor(page, 'public/gen-arabic-letter.pdf');
    const input = await editBlock(page, 'إعلان عن ورشة عمل');
    await input.fill('دعوة إلى ورشة عمل');
    await input.press('Escape');
    const pdf = await downloadAndInspect(page);
    const line = pdf.pages[0]!.lines.find((l) =>
      compact(l.text).includes(compact('دعوة إلى ورشة عمل')),
    );
    expect(line).toBeDefined();
    expect(line!.fonts.join(' ')).toMatch(/NotoNaskhArabic/);
    expect(compact(pdf.pages[0]!.text)).not.toContain(compact('إعلان عن ورشة عمل'));
  });

  test('keeps the original font when new letters need a similar one', async ({ page }) => {
    await openEditor(page, 'public/invoice-generated.pdf');
    const input = await editBlock(page, 'INVOICE');
    // "INVOICE" uses a subset font: R, P and T are not in it.
    await input.fill('INVOICE RECEIPT');
    await input.press('Escape');
    await expect(page.getByTestId('editor-status')).toContainText(
      'a similar font is used for them',
    );
    const pdf = await downloadAndInspect(page);
    const fonts = pdf.pages[0]!.lines.filter((l) =>
      /INVOICE|RECEIPT/.test(compact(l.text)),
    ).flatMap((l) => l.fonts);
    // The letters the font has stay in it; only the missing ones use the similar font.
    expect(fonts.join(' ')).toMatch(/Helvetica-Bold/);
    expect(fonts.join(' ')).toMatch(/LiberationSans-Bold/);
  });

  test('loads the full family of a free font by name for letters the file lacks', async ({
    page,
  }) => {
    // The font service is stubbed: a known font file stands in for Poppins, so the test is
    // offline and the PDF shows which font drew the new letters.
    const stand = readFileSync(
      new URL('../../../../packages/pdf-ops/fonts/Carlito-Regular.ttf', import.meta.url),
    );
    const asked: string[] = [];
    await page.route('https://api.fontsource.org/v1/fonts/**', (r) => {
      asked.push(new URL(r.request().url()).pathname);
      return r.fulfill({ json: { weights: [400, 600, 700], styles: ['normal', 'italic'] } });
    });
    await page.route('https://cdn.jsdelivr.net/fontsource/**', (r) =>
      r.fulfill({ body: stand, contentType: 'font/ttf' }),
    );
    await openEditor(page, 'public/flyer-designed-webfonts.pdf');
    const input = await editBlock(page, 'When: 10:00 to 17:00');
    await expect
      .poll(() => input.evaluate((el) => getComputedStyle(el).fontFamily))
      .toContain('ope-real-');
    expect(asked).toContain('/v1/fonts/poppins');
    await input.fill('When: 10:00 to 17:00, quiz & jazz');
    await input.press('Escape');
    await showProperties(page);
    await expect(page.getByTestId('font-source')).toContainText('full font loaded');
    await expect(page.getByTestId('font-replaced')).toHaveCount(0);
    const pdf = await downloadAndInspect(page);
    const fonts = pdf.pages[0]!.lines.filter((l) => compact(l.text).includes('quiz'))
      .flatMap((l) => l.fonts)
      .join(' ');
    // The file's own Poppins for its letters, the full family for the rest, no look-alike.
    expect(fonts).toContain('Poppins');
    expect(fonts).toContain('Carlito');
    expect(fonts).not.toContain('Liberation');
  });

  test('uses a font file the user uploads for letters the file lacks', async ({ page }) => {
    await openEditor(page, 'public/invoice-generated.pdf');
    const input = await editBlock(page, 'INVOICE');
    await input.fill('INVOICE RECEIPT');
    await input.press('Escape');
    await showProperties(page);
    await expect(page.getByTestId('font-replaced')).toBeVisible();
    // Any real font file will do: Caladea stands in for the original Helvetica Bold.
    await page
      .getByTestId('upload-font')
      .setInputFiles(
        fileURLToPath(
          new URL('../../../../packages/pdf-ops/fonts/Caladea-Bold.ttf', import.meta.url),
        ),
      );
    await expect(page.getByTestId('font-source')).toContainText('your font file');
    await expect(page.getByTestId('font-replaced')).toHaveCount(0);
    const pdf = await downloadAndInspect(page);
    const fonts = pdf.pages[0]!.lines.filter((l) => /INVOICE|RECEIPT/.test(compact(l.text)))
      .flatMap((l) => l.fonts)
      .join(' ');
    expect(fonts).toMatch(/Helvetica-Bold/);
    expect(fonts).toMatch(/Caladea/);
    expect(fonts).not.toMatch(/LiberationSans/);
  });

  test('says a scanned page is an image', async ({ page }) => {
    await openEditor(page, 'public/scanned-page-generated.pdf');
    await tool(page, 'Edit text and images').click();
    await expect(page.getByTestId('scanned-notice')).toContainText('This page is an image');
  });
});
