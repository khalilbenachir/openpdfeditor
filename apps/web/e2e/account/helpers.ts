/**
 * Accounts and billing tests need the API with the fake payment provider and
 * the test outbox (see OPERATIONS.md, "Accounts and billing"). They change the
 * paywall for everyone, so they run on their own: E2E_ACCOUNTS=1.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const CLI = resolve(import.meta.dirname, '../../../api/dist/settings-cli.js');

/** Runs the settings command (the API must use SETTINGS_CACHE_MS=0 to see it at once). */
export function settings(...args: string[]) {
  execFileSync(process.execPath, [CLI, ...args], { stdio: 'pipe' });
}

export function paywall(mode: 'off' | 'soft' | 'on', ends?: string) {
  settings('paywall', mode, ...(ends ? ['--ends', ends] : []));
}

let n = 0;
export const newEmail = () => `e2e-${Date.now()}-${n++}@accounts.test`;

/** The last sign-in link sent to this address. */
export async function lastLink(request: APIRequestContext, email: string): Promise<string> {
  let link = '';
  await expect
    .poll(async () => {
      const r = await request.get(`${API}/auth/dev/outbox?to=${encodeURIComponent(email)}`);
      const mails = (await r.json()) as { link: string }[];
      link = mails.at(-1)?.link ?? '';
      return link;
    })
    .not.toBe('');
  // Emails point at WEB_URL; the tests' site runs on the Playwright base URL.
  const u = new URL(link);
  return u.pathname + u.hash;
}

/** Signs in through the page, the way a person does. */
export async function signIn(page: Page, email = newEmail(), locale = 'en') {
  await page.goto(`/${locale}/signin`);
  await page.getByRole('textbox').fill(email);
  await page.getByRole('button', { name: /link|lien|enlace|inloglink|رابط/i }).click();
  await expect(page.getByTestId('signin-sent')).toBeVisible();
  await page.goto(await lastLink(page.request, email));
  await expect(page).toHaveURL(new RegExp(`/${locale}/account$`));
  await expect(page.getByTestId('account-email')).toHaveText(email);
  return email;
}
