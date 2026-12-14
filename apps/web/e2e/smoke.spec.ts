import { expect, test } from '@playwright/test';

test('English home page shows the product name', async ({ page }) => {
  await page.goto('/en');
  await expect(page).toHaveTitle(/OpenPDFEditor/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Edit any PDF online. Fast, simple, private.' }),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('Arabic home page is right to left', async ({ page }) => {
  await page.goto('/ar');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('the root redirects to a language', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/(en|fr|es|pt|nl|ar)$/);
});
