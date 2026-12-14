import { expect, test } from '@playwright/test';
import { numberedPdf } from '../tools/helpers';

/** After one visit, the browser tools work without a connection (installable PWA). */
test('page tools work offline after the first visit', async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  test.skip(browserName !== 'chromium' || isMobile, 'service worker check in desktop Chromium');
  test.setTimeout(90_000);
  await page.goto('/en/merge-pdf');
  // Wait for the worker to install (precache) and to keep this language's pages.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const pages = await caches.open('ope-pages');
          return !!(await pages.match('/en/split-pdf')) && !!navigator.serviceWorker.controller;
        }),
      { timeout: 60_000 },
    )
    .toBe(true);

  await context.setOffline(true);
  // A page never opened before, straight from the cache.
  await page.goto('/en/split-pdf');
  await page.goto('/en/merge-pdf');
  await expect(page.getByRole('button', { name: 'Choose PDF files' })).toBeEnabled({
    timeout: 15_000,
  });
  await page.getByTestId('file-input').setInputFiles([
    numberedPdf(2, 'a.pdf'),
    numberedPdf(1, 'b.pdf'),
  ] as {
    name: string;
    mimeType: string;
    buffer: Buffer;
  }[]);
  await page.getByRole('button', { name: 'Merge PDF' }).click();
  await expect(page.getByRole('button', { name: 'Download' })).toBeVisible({ timeout: 20_000 });
  await context.setOffline(false);
});

test('the site is installable', async ({ request }) => {
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    display: string;
    icons: { sizes: string; purpose?: string }[];
  };
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((i) => i.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  );
  expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  expect((await request.get('/icons/512.png')).status()).toBe(200);
});
