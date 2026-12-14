import { expect, test } from '@playwright/test';

const TOOLS = [
  ['Edit PDF', '/en/edit-pdf'],
  ['Merge PDF', '/en/merge-pdf'],
  ['Split PDF', '/en/split-pdf'],
  ['Organize PDF', '/en/organize-pdf'],
  ['Compress PDF', '/en/compress-pdf'],
  ['Sign PDF', '/en/sign-pdf'],
  ['PDF to JPG', '/en/pdf-to-jpg'],
  ['JPG to PDF', '/en/jpg-to-pdf'],
  ['Protect PDF', '/en/protect-pdf'],
  ['Unlock PDF', '/en/unlock-pdf'],
];

test('the home page links to every tool', async ({ page }) => {
  await page.goto('/en');
  const nav = page.getByRole('navigation', { name: 'Tools' });
  for (const [name, href] of TOOLS) {
    await expect(nav.getByRole('link', { name: new RegExp(`^${name}`) })).toHaveAttribute(
      'href',
      href!,
    );
  }
});

test('tool pages are translated and right to left in Arabic', async ({ page }) => {
  await page.goto('/ar/merge-pdf');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1, name: 'دمج PDF' })).toBeVisible();
});
