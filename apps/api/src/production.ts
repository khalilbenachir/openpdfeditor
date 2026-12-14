import type { Config } from '@ope/jobs/server';
import type { AccountsConfig } from './accounts/accounts.config';

/**
 * Settings that are fine on a laptop but unsafe on the internet. In production
 * the API refuses to start while any of these is left at its development value.
 */
export function productionProblems(c: Config, a: AccountsConfig): string[] {
  const p: string[] = [];
  if (!c.turnstileSecret) p.push('TURNSTILE_SECRET is empty (server jobs open to bots)');
  if (c.ipSalt === 'dev-salt' || c.ipSalt.length < 16)
    p.push('IP_SALT is the development value or shorter than 16 characters');
  if (c.s3.accessKeyId === 'ope' || c.s3.secretAccessKey === 'ope-secret')
    p.push('S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY are the development values');
  if (c.webOrigins.some((o) => o.startsWith('http://')))
    p.push('WEB_ORIGINS lists a plain http:// origin');
  if (!a.webUrl.startsWith('https://')) p.push('WEB_URL is not https');
  if (!a.cookieSecure) p.push('COOKIE_SECURE is off');
  if (a.billing.provider === 'fake') p.push('BILLING_PROVIDER is fake');
  if (a.billing.provider === 'paddle' && (!a.billing.paddleApiKey || !a.billing.webhookSecret))
    p.push('PADDLE_API_KEY or PADDLE_WEBHOOK_SECRET is empty');
  if (!a.smtpUrl) p.push('SMTP_URL is empty (sign-in emails would only go to the log)');
  return p;
}
