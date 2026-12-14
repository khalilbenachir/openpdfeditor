import { expect, test } from '@playwright/test';
import { openPdf } from '../helpers/pdf';

/**
 * Arabic pages are mirrored: the logo starts on the right, the editor's tool rail
 * sits on the right. The PDF page itself is never mirrored. Screenshots of both
 * are attached to the report for a visual check.
 */
test.describe('Arabic layout is mirrored', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop layout');

  test('landing page', async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/ar');
    const width = page.viewportSize()!.width;
    const logo = (await page
      .getByRole('banner')
      .getByRole('link', { name: /OpenPDFEditor/ })
      .boundingBox())!;
    const cta = (await page
      .getByRole('banner')
      .getByRole('link', { name: 'تعديل ملف PDF' })
      .boundingBox())!;
    expect(logo.x).toBeGreaterThan(width / 2);
    expect(cta.x + cta.width).toBeLessThan(width / 2);
    await info.attach('landing-ar', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });

    await page.goto('/en');
    const logoEn = (await page
      .getByRole('banner')
      .getByRole('link', { name: /OpenPDFEditor/ })
      .boundingBox())!;
    expect(logoEn.x).toBeLessThan(width / 2);
  });

  test('editor', async ({ page }, info) => {
    await page.goto('/ar/edit-pdf');
    await openPdf(page, 'public/irs-w9-form.pdf', 'اختر ملف PDF');
    const width = page.viewportSize()!.width;
    const rail = (await page.getByRole('toolbar', { name: 'الأدوات' }).boundingBox())!;
    expect(rail.x).toBeGreaterThan(width / 2);
    // The page is drawn as in the file: left to right, not flipped.
    const surface = page.getByTestId('surface-p0');
    expect(await surface.evaluate((el) => getComputedStyle(el).direction)).toBe('ltr');
    expect(await surface.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    await info.attach('editor-ar', { body: await page.screenshot(), contentType: 'image/png' });
  });
});
