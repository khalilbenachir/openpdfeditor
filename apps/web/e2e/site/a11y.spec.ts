import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openPdf } from '../helpers/pdf';
import { PAGES, PRIVATE_PAGES } from './pages';

/** WCAG 2.2 AA (and the A and 2.0/2.1 rules it includes). */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function axe(page: Page, exclude: string[] = []) {
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  for (const sel of exclude) builder = builder.exclude(sel);
  const { violations } = await builder.analyze();
  // A readable failure: rule, impact and the first few elements.
  return violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
  }));
}

test.describe('axe: zero WCAG 2.2 AA violations', () => {
  // Desktop and phone Chromium are enough: the markup is the same in every browser.
  test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

  for (const locale of ['en', 'ar']) {
    for (const path of [...PAGES, ...PRIVATE_PAGES]) {
      test(`/${locale}${path}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto(`/${locale}${path}`);
        await page.waitForLoadState('networkidle');
        expect(await axe(page)).toEqual([]);
      });
    }
  }

  test('the editor with a file open', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/en/edit-pdf');
    await openPdf(page, 'public/irs-w9-form.pdf');
    // Form fields drawn over the PDF keep the size the file gives them (WCAG 2.5.8,
    // "essential" exception): check them on their own, without the target-size rule.
    expect(await axe(page, ['[data-testid^="fields-"]'])).toEqual([]);
    const fields = await new AxeBuilder({ page })
      .withTags(TAGS)
      .include('[data-testid^="fields-"]')
      .disableRules(['target-size'])
      .analyze();
    expect(fields.violations.map((v) => v.id)).toEqual([]);
  });

  test('a page tool with files added', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/en/merge-pdf');
    await expect(page.getByRole('button', { name: 'Choose PDF files' })).toBeEnabled();
    await page
      .getByTestId('file-input')
      .setInputFiles([
        new URL('../../../../corpus/public/invoice-generated.pdf', import.meta.url).pathname,
      ]);
    await expect(page.getByTestId('file-list').locator('li')).toHaveCount(1);
    expect(await axe(page)).toEqual([]);
  });
});
