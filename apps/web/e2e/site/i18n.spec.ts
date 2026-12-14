import { expect, test } from '@playwright/test';

test('the language switcher keeps the page and is remembered', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.goto('/en/merge-pdf');
  const header = page.getByRole('banner');
  await header.getByTestId('language-switcher').locator('summary').click();
  await header.getByRole('link', { name: 'Nederlands' }).click();
  await expect(page).toHaveURL(/\/nl\/merge-pdf$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  // The next visit to "/" opens in Dutch, although the browser asks for English.
  await page.goto('/');
  await expect(page).toHaveURL(/\/nl$/);
});

test('the first visit picks the language from the browser', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'pt-BR' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page).toHaveURL(/\/pt$/);
  await context.close();
});

test('a PDF dropped on the home page opens in the editor', async ({ page }) => {
  await page.goto('/en');
  await page
    .getByTestId('hero-file-input')
    .setInputFiles(
      new URL('../../../../corpus/public/invoice-generated.pdf', import.meta.url).pathname,
    );
  await expect(page).toHaveURL(/\/en\/edit-pdf$/);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
});

test('skip link moves focus to the main content', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit tabs to links only with Option+Tab');
  await page.goto('/en');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await skip.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});
