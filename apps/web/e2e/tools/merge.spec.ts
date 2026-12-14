import { expect, test } from '@playwright/test';
import { addFiles, inspectPdf, numberedPdf, openTool, pageTexts, runAndDownload } from './helpers';

test.describe('merge', () => {
  test('merges files in the chosen order', async ({ page }) => {
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, ['public/invoice-generated.pdf', numberedPdf(3)]);
    const list = page.getByTestId('file-list');
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list).toContainText('3 pages');
    // Put the numbered file first.
    await page.getByRole('button', { name: 'Move numbered.pdf up' }).click();
    await expect(list.locator('li').first()).toHaveAttribute('data-file', 'numbered.pdf');
    const { name, bytes } = await runAndDownload(page, 'Merge PDF');
    expect(name).toBe('merged.pdf');
    const info = inspectPdf(bytes);
    expect(info.pageCount).toBe(4);
    expect(pageTexts(bytes).slice(0, 3)).toEqual(['Page 1', 'Page 2', 'Page 3']);
    expect(info.pages[3]!.text).toContain('INVOICE');
  });

  test('needs two files, and removes a file', async ({ page }) => {
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, [numberedPdf(1, 'a.pdf'), numberedPdf(1, 'b.pdf')]);
    await page.getByRole('button', { name: 'Remove b.pdf' }).click();
    await expect(page.getByText('Add at least 2 files to continue.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Merge PDF' })).toBeDisabled();
  });

  test('opens a password-protected file with its password', async ({ page }) => {
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, [numberedPdf(2), 'public/password-protected.pdf']);
    await expect(
      page.getByText('Enter the password of each locked file to continue.'),
    ).toBeVisible();
    const pw = page.getByLabel('Password for password-protected.pdf');
    await pw.fill('wrong');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByText('That password is not right. Try again.')).toBeVisible();
    await pw.fill('openpdfeditor');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByTestId('file-list')).toContainText('1 page');
    const { bytes } = await runAndDownload(page, 'Merge PDF');
    const info = inspectPdf(bytes);
    expect(info.encrypted).toBe(false);
    expect(info.pageCount).toBe(3);
    expect(info.pages[2]!.text).toContain('INVOICE');
  });

  test('refuses files that are not PDFs', async ({ page }) => {
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, [
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') },
    ]);
    await expect(page.getByText('notes.txt is not a PDF.')).toBeVisible();
  });
});
