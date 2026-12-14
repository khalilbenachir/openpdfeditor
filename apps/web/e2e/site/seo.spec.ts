import { expect, test } from '@playwright/test';
import { LOCALES, PAGES, TOOL_SLUGS } from './pages';

test.describe('SEO', () => {
  test.skip(
    ({ browserName, isMobile }) => browserName !== 'chromium' || isMobile,
    'once is enough',
  );

  for (const path of PAGES) {
    test(`metadata on /fr${path}`, async ({ page }) => {
      await page.goto(`/fr${path}`);
      const head = page.locator('head');
      const title = await page.title();
      expect(title.length).toBeGreaterThan(5);
      expect(title).toContain('OpenPDFEditor');
      await expect(head.locator('meta[name="description"]')).toHaveAttribute('content', /.{40,}/);
      await expect(head.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        new RegExp(`/fr${path}$`),
      );
      // hreflang: the six languages plus x-default pointing to English.
      const alternates = head.locator('link[rel="alternate"][hreflang]');
      await expect(alternates).toHaveCount(LOCALES.length + 1);
      for (const l of LOCALES)
        await expect(head.locator(`link[hreflang="${l}"]`)).toHaveAttribute(
          'href',
          new RegExp(`/${l}${path}$`),
        );
      await expect(head.locator('link[hreflang="x-default"]')).toHaveAttribute(
        'href',
        new RegExp(`/en${path}$`),
      );
      await expect(head.locator('meta[property="og:image"]').first()).toHaveAttribute(
        'content',
        /\/og\/fr\/.+\.png$/,
      );
      // Structured data parses, and nothing says the site is free.
      for (const json of await page
        .locator('script[type="application/ld+json"]')
        .allTextContents()) {
        const data = JSON.parse(json) as unknown;
        expect(JSON.stringify(data)).not.toMatch(/"price"|isAccessibleForFree|\bfree\b/i);
      }
      expect(await page.locator('body').innerText()).not.toMatch(/\bgratuit/i);
    });
  }

  test('one sitemap lists every page in every language', async ({ request }) => {
    const xml = await (await request.get('/sitemap.xml')).text();
    for (const l of LOCALES) for (const path of PAGES) expect(xml).toContain(`/${l}${path}</loc>`);
    expect(xml).toContain('hreflang="x-default"');
    expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap:');
  });

  test('Open Graph pictures exist for each tool', async ({ request }) => {
    for (const slug of TOOL_SLUGS) {
      const r = await request.get(`/og/ar/${slug}.png`);
      expect(r.status()).toBe(200);
      expect(r.headers()['content-type']).toBe('image/png');
    }
  });

  test('tool pages say where the file goes', async ({ page }) => {
    await page.goto('/en/merge-pdf');
    await expect(page.getByTestId('privacy-claim')).toHaveText(
      'Your file never leaves your device.',
    );
    await page.goto('/en/word-to-pdf');
    await expect(page.getByTestId('privacy-claim')).toContainText('deleted within an hour');
  });
});
