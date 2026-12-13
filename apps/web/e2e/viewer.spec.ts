import { expect, test, type Page } from '@playwright/test';
import { corpusPath, openPdf } from './helpers/pdf';

/** Inside the main page list (thumbnails also carry data-page). */
const list = (page: Page, selector: string) => page.getByTestId('page-list').locator(selector);

const errors = (page: Page) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && list.push(m.text()));
  return list;
};

test.describe('viewer', () => {
  test('opens a PDF and shows its first page with selectable text', async ({ page }) => {
    const errs = errors(page);
    await page.goto('/en/edit-pdf');
    await openPdf(page, 'public/irs-w9-form.pdf');
    await expect(page.getByTestId('page-count')).toHaveText('of 6');
    await expect(list(page, '[data-page="1"] [data-text-layer]')).toContainText(
      'Request for Taxpayer',
    );
    expect(errs).toEqual([]);
  });

  test('first page appears quickly for a large file', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'timing is checked on one browser');
    await page.goto('/en/edit-pdf');
    // Wait for the engine so we time opening the file, not downloading the WASM.
    await expect(page.getByRole('button', { name: 'Choose a PDF' })).toBeEnabled();
    const start = Date.now();
    await page
      .getByTestId('file-input')
      .setInputFiles(corpusPath('public/nist-sp800-53r5-large.pdf'));
    await expect(list(page, '[data-page="1"]')).toHaveAttribute('data-rendered', 'true', {
      timeout: 10_000,
    });
    const ms = Date.now() - start;
    test.info().annotations.push({ type: 'first-page-ms', description: String(ms) });
    expect(ms).toBeLessThan(2_000);
    await expect(page.getByTestId('page-count')).toHaveText('of 492');
  });

  test('renders only the pages near the screen', async ({ page }) => {
    await page.goto('/en/edit-pdf');
    await openPdf(page, 'public/nist-sp800-53r5-large.pdf');
    expect(await page.locator('[data-testid=page-list] [data-page]').count()).toBeLessThan(8);
  });

  test('navigates with the page box, buttons and keyboard', async ({ page }) => {
    await page.goto('/en/edit-pdf');
    await openPdf(page, 'public/nist-sp800-63b-large.pdf');
    const box = page.getByLabel('Page number');
    await box.fill('40');
    await box.press('Enter');
    await expect(list(page, '[data-page="40"]')).toHaveAttribute('data-rendered', 'true');
    await expect(box).toHaveValue('40');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(box).toHaveValue('41');
    await page.getByTestId('page-list').focus();
    await page.keyboard.press('PageDown');
    await expect(box).toHaveValue('42');
    await page.keyboard.press('PageUp');
    await expect(box).toHaveValue('41');
  });

  test('zooms in, out and back to fit width', async ({ page }) => {
    await page.goto('/en/edit-pdf');
    await openPdf(page, 'public/invoice-generated.pdf');
    const pages = page.getByTestId('page-list');
    const fit = Number(await pages.getAttribute('data-scale'));
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect
      .poll(async () => Number(await pages.getAttribute('data-scale')))
      .toBeGreaterThan(fit);
    await page.getByRole('combobox', { name: 'Zoom' }).selectOption('0.5');
    await expect(pages).toHaveAttribute('data-scale', '0.5');
    const pageBox = await list(page, '[data-page="1"]').boundingBox();
    expect(pageBox!.width).toBeCloseTo(595 * 0.5, -1);
    await page.getByRole('combobox', { name: 'Zoom' }).selectOption('fit-width');
    await expect(pages).toHaveAttribute('data-scale', String(fit));
  });

  test('thumbnails jump to a page', async ({ page, isMobile }) => {
    await page.goto('/en/edit-pdf');
    await openPdf(page, 'public/wikipedia-ar-rabat.pdf');
    // Small screens start with the thumbnails closed.
    if (isMobile) await page.getByRole('button', { name: 'Show or hide page thumbnails' }).click();
    await page.getByRole('button', { name: 'Go to page 3' }).click();
    await expect(page.getByLabel('Page number')).toHaveValue('3');
  });

  test('asks for the password of a protected file and opens it', async ({ page }) => {
    await page.goto('/en/edit-pdf');
    await page.getByTestId('file-input').setInputFiles(corpusPath('public/password-protected.pdf'));
    await expect(page.getByRole('heading', { name: 'This PDF is protected' })).toBeVisible();
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByText('That password is not right. Try again.')).toBeVisible();
    await page.getByLabel('Password').fill('openpdfeditor');
    await page.getByRole('button', { name: 'Open' }).click();
    await expect(list(page, '[data-page="1"]')).toHaveAttribute('data-rendered', 'true');
  });

  test('says so when the file is not a PDF', async ({ page }) => {
    await page.goto('/en/edit-pdf');
    await expect(page.getByRole('button', { name: 'Choose a PDF' })).toBeEnabled();
    await page
      .getByTestId('file-input')
      .setInputFiles({
        name: 'notes.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('hello'),
      });
    await expect(page.getByText(/not a PDF we can open/)).toBeVisible();
  });

  test('works in Arabic, right to left', async ({ page }) => {
    await page.goto('/ar/edit-pdf');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await openPdf(page, 'public/wikipedia-ar-rabat.pdf', 'اختر ملف PDF');
    await expect(page.getByTestId('page-count')).toContainText('من');
    await expect(list(page, '[data-page="1"] [data-text-layer]')).toContainText('الرباط');
  });

  test('scrolls a 492-page file without long main-thread tasks', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Long Tasks API is Chromium-only');
    await page.goto('/en/edit-pdf');
    await openPdf(page, 'public/nist-sp800-53r5-large.pdf');
    await page.evaluate(() => {
      const w = window as unknown as { longTasks: number[] };
      w.longTasks = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.longTasks.push(e.duration);
      }).observe({ type: 'longtask' });
    });
    const scroller = page.getByTestId('page-list');
    for (let i = 0; i < 40; i++) {
      await scroller.evaluate((el) => el.scrollBy(0, 400));
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(500);
    const longTasks = await page.evaluate(
      () => (window as unknown as { longTasks: number[] }).longTasks,
    );
    test.info().annotations.push({ type: 'long-tasks', description: JSON.stringify(longTasks) });
    expect(longTasks.filter((d) => d > 50)).toEqual([]);
  });
});
