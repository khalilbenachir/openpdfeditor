import { expect, test } from '@playwright/test';
import * as mupdf from 'mupdf';
import { addFiles, inspectPdf, numberedPdf, openTool, pageTexts, runAndDownload } from './helpers';

test.describe('protect and unlock', () => {
  test('protects a PDF with a password', async ({ page }) => {
    await openTool(page, 'protect-pdf', 'Choose a PDF');
    await addFiles(page, [numberedPdf(2)]);
    const action = page.getByRole('button', { name: 'Protect PDF' });
    await expect(page.getByText('Enter a password.')).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill('a,b');
    await expect(page.getByText('A password cannot contain a comma.')).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill('s3cret pass');
    await page.getByLabel('Repeat the password').fill('s3cret');
    await expect(page.getByText('The two passwords are not the same.')).toBeVisible();
    await expect(action).toBeDisabled();
    await page.getByLabel('Repeat the password').fill('s3cret pass');
    const { name, bytes } = await runAndDownload(page, 'Protect PDF');
    expect(name).toBe('numbered-protected.pdf');
    expect(inspectPdf(bytes).encrypted).toBe(true);
    const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
    expect(doc.authenticatePassword('wrong')).toBe(0);
    expect(doc.authenticatePassword('s3cret pass')).toBeGreaterThan(0);
    expect(pageTexts(new Uint8Array(bytes)).length).toBe(2);
  });

  test('unlocks a PDF with its password', async ({ page }) => {
    await openTool(page, 'unlock-pdf', 'Choose a PDF');
    await addFiles(page, ['public/password-protected.pdf']);
    await page.getByLabel('Password for password-protected.pdf').fill('nope');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(page.getByText('That password is not right. Try again.')).toBeVisible();
    await page.getByLabel('Password for password-protected.pdf').fill('openpdfeditor');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(page.getByText('The password and restrictions will be removed.')).toBeVisible();
    const { name, bytes } = await runAndDownload(page, 'Unlock PDF');
    expect(name).toBe('password-protected-unlocked.pdf');
    const info = inspectPdf(bytes);
    expect(info.encrypted).toBe(false);
    expect(info.pages[0]!.text).toContain('INVOICE');
  });

  test('says when a PDF has no password', async ({ page }) => {
    await openTool(page, 'unlock-pdf', 'Choose a PDF');
    await addFiles(page, [numberedPdf(1)]);
    await expect(page.getByText('This PDF has no password or restrictions.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Unlock PDF' })).toBeDisabled();
  });
});
