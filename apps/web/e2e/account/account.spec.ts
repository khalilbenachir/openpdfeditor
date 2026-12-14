import { expect, test } from '@playwright/test';
import { addFiles, numberedPdf, openTool, runAndDownload } from '../tools/helpers';
import { openEditor } from '../editor/helpers';
import { download } from '../helpers/pdf';
import { API, newEmail, paywall, settings, signIn } from './helpers';

// One paywall for the whole site: these tests take turns.
test.describe.configure({ mode: 'serial' });

test.beforeEach(() => {
  paywall('off');
  settings('plans', 'reset');
});
test.afterAll(() => {
  paywall('off');
  settings('plans', 'reset');
});

test.describe('sign in', () => {
  test('signs in with an email link and signs out', async ({ page }) => {
    await page.goto('/en');
    await expect(page.getByTestId('header-signin')).toBeVisible();
    const email = await signIn(page);
    await page.goto('/en');
    await expect(page.getByTestId('header-account')).toBeVisible();
    await page.goto('/en/account');
    await expect(page.getByTestId('plan-name')).toHaveText('Basic');
    await expect(page.getByTestId('usage-open')).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.getByTestId('header-signin')).toBeVisible();
    expect(email).toContain('@');
  });

  test('a used link does not work twice', async ({ page, context }) => {
    const email = newEmail();
    await page.goto('/fr/signin');
    await page.getByLabel('Adresse e-mail').fill(email);
    await page.getByRole('button', { name: 'Recevoir un lien de connexion' }).click();
    await expect(page.getByText('Consultez vos e-mails')).toBeVisible();
    const r = await page.request.get(`${API}/auth/dev/outbox?to=${email}`);
    const link = new URL(((await r.json()) as { link: string }[]).at(-1)!.link);
    await page.goto(link.pathname + link.hash);
    await expect(page).toHaveURL(/\/fr\/account$/);
    // The token left the address bar; a second browser cannot use it.
    const other = await context.browser()!.newPage();
    await other.goto(link.pathname + link.hash);
    await expect(other.getByText('Ce lien ne fonctionne pas')).toBeVisible();
    await other.close();
  });

  test('works right to left in Arabic', async ({ page }) => {
    await signIn(page, newEmail(), 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'حسابك' })).toBeVisible();
  });
});

test.describe('paywall', () => {
  test('off: a signed-out visitor downloads', async ({ page }) => {
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, [numberedPdf(1, 'a.pdf'), numberedPdf(1, 'b.pdf')]);
    const { name } = await runAndDownload(page, 'Merge PDF');
    expect(name).toBe('merged.pdf');
    await expect(page.getByTestId('paywall')).toHaveCount(0);
  });

  test('on: a signed-out visitor is asked to sign in, in a tool and in the editor', async ({
    page,
  }) => {
    paywall('on');
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, [numberedPdf(1, 'a.pdf'), numberedPdf(1, 'b.pdf')]);
    await page.getByRole('button', { name: 'Merge PDF', exact: true }).click();
    const dialog = page.getByTestId('paywall');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading')).toHaveText('Sign in to download');
    await expect(dialog.getByRole('link', { name: 'Sign in' })).toHaveAttribute('target', '_blank');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    // The files are still there.
    await expect(page.getByTestId('file-list').locator('li')).toHaveCount(2);

    await openEditor(page);
    await page.getByRole('button', { name: 'Download' }).click();
    await expect(page.getByTestId('paywall')).toBeVisible();
  });

  test('soft: everything works, with a banner giving the date', async ({ page }) => {
    paywall('soft', '2027-02-01');
    await page.goto('/en');
    await expect(page.getByTestId('paywall-banner')).toContainText('February 1, 2027');
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, [numberedPdf(1, 'a.pdf'), numberedPdf(1, 'b.pdf')]);
    await runAndDownload(page, 'Merge PDF');
  });

  test('on: the basic plan has a daily limit and a size limit', async ({ page }) => {
    paywall('on');
    settings('plans', JSON.stringify({ basic: { limits: { filesPerDay: 2, maxFileMb: 1 } } }));
    await signIn(page);

    await openTool(page, 'compress-pdf', 'Choose a PDF');
    await addFiles(page, ['public/nist-sp800-63b-large.pdf']); // 1.5 MB
    await page.getByRole('button', { name: 'Compress PDF', exact: true }).click();
    await expect(page.getByTestId('paywall').getByRole('heading')).toHaveText(
      'Upgrade to keep going',
    );
    await expect(
      page.getByTestId('paywall').getByRole('link', { name: 'See plans' }),
    ).toBeVisible();

    for (let i = 0; i < 2; i++) {
      await openTool(page, 'merge-pdf', 'Choose PDF files');
      await addFiles(page, [numberedPdf(1, 'a.pdf'), numberedPdf(1, 'b.pdf')]);
      await runAndDownload(page, 'Merge PDF');
    }
    await openTool(page, 'merge-pdf', 'Choose PDF files');
    await addFiles(page, [numberedPdf(1, 'a.pdf'), numberedPdf(1, 'b.pdf')]);
    await page.getByRole('button', { name: 'Merge PDF', exact: true }).click();
    await expect(page.getByTestId('paywall').getByRole('heading')).toHaveText(
      'Upgrade to keep going',
    );

    await page.goto('/en/account');
    await expect(page.getByTestId('usage')).toContainText('Files today: 2 of 2');
  });
});

test.describe('billing', () => {
  test('subscribes, cancels and keeps the plan', async ({ page }) => {
    paywall('on');
    await signIn(page);
    await page.goto('/en/pricing');
    await expect(page.getByTestId('pro-price')).toHaveText('[YOUR PRICE]');
    await page.getByRole('radio', { name: 'Yearly' }).click();
    await page.getByTestId('buy-pro').click();
    await expect(page.getByRole('heading', { name: 'Test checkout' })).toBeVisible();
    await page.getByRole('button', { name: 'Pay (test)' }).click();
    await expect(page).toHaveURL(/\/en\/account\?checkout=done$/);
    await expect(page.getByText('Thank you! Your Pro plan is active.')).toBeVisible();
    await expect(page.getByTestId('plan-name')).toHaveText('Pro');
    await expect(page.getByText('billed yearly')).toBeVisible();
    await expect(page.getByTestId('plan-status')).toContainText('Renews on');

    // Pro has no daily limit.
    for (let i = 0; i < 3; i++) {
      await openTool(page, 'merge-pdf', 'Choose PDF files');
      await addFiles(page, [numberedPdf(1, 'a.pdf'), numberedPdf(1, 'b.pdf')]);
      await runAndDownload(page, 'Merge PDF');
    }

    // Keep a result in "My files", then find it on the account page.
    await page.getByTestId('save-to-files').click();
    await expect(page.getByTestId('save-to-files')).toHaveText('Saved');
    await page.goto('/en/account');
    await expect(page.getByTestId('file-list')).toContainText('merged.pdf');

    await page.getByTestId('cancel-plan').click();
    await expect(page.getByTestId('plan-status')).toContainText('Cancelled. Pro stays on until');
    await expect(page.getByTestId('plan-name')).toHaveText('Pro');
    await page.getByTestId('resume-plan').click();
    await expect(page.getByTestId('plan-status')).toContainText('Renews on');
  });

  test('a signed-out visitor is sent to sign in first', async ({ page }) => {
    await page.goto('/en/pricing');
    await page.getByTestId('buy-pro').click();
    await expect(page).toHaveURL(/\/en\/signin\?next=%2Fen%2Fpricing$/);
  });

  test('saves an edited PDF to my files from the editor', async ({ page }) => {
    await signIn(page);
    await openEditor(page);
    const bytes = await download(page);
    expect(bytes.length).toBeGreaterThan(1000);
    await page.getByTestId('save-to-files').click();
    await expect(page.getByTestId('save-to-files')).toHaveText('Saved');
  });

  test('deletes the account', async ({ page }) => {
    await signIn(page);
    await page.getByRole('button', { name: 'Delete my account' }).click();
    await page.getByRole('button', { name: 'Delete forever' }).click();
    await expect(page).toHaveURL(/\/en$/);
    await page.goto('/en/account');
    await expect(page.getByText('You are signed out')).toBeVisible();
  });
});
