import { expect, test } from '@playwright/test';
import { download, inspectPdf, openPdf } from '../helpers/pdf';
import { tool } from '../editor/helpers';

test.describe('sign PDF', () => {
  test('shows only the signing tools and signs the file', async ({ page }) => {
    await page.goto('/en/sign-pdf');
    await expect(page.getByRole('heading', { name: 'Sign PDF', level: 1 })).toBeVisible();
    await openPdf(page, 'public/irs-w9-form.pdf');
    const rail = page.getByRole('toolbar', { name: 'Tools' });
    await expect(rail.getByRole('button')).toHaveCount(7);
    await expect(tool(page, 'Sign')).toBeVisible();
    await expect(tool(page, 'Draw')).toHaveCount(0);
    await tool(page, 'Sign').click();
    await page.getByRole('tab', { name: 'Type' }).click();
    await page.getByLabel('Your name', { exact: true }).fill('Ada Lovelace');
    await page.getByRole('button', { name: 'Place on page' }).click();
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download', exact: true }).click(),
    ]);
    expect(file.suggestedFilename()).toBe('irs-w9-form-signed.pdf');
    const bytes = await download(page);
    const line = inspectPdf(bytes).pages[0]!.lines.find((l) =>
      l.text.replace(/\s/g, '').includes('AdaLovelace'),
    );
    expect(line?.fonts.join(' ')).toMatch(/Caveat/);
  });
});
