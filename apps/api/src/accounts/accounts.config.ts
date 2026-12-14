import { PAYWALL_MODES } from '@ope/billing';
import { z } from 'zod';

const prod = process.env.NODE_ENV === 'production';
const flag = (d: boolean) =>
  z
    .enum(['0', '1', 'true', 'false', ''])
    .optional()
    .transform((v) => (v === undefined || v === '' ? d : v === '1' || v === 'true'));

const schema = z.object({
  /** The site, for links in emails and redirects after sign-in or checkout. */
  WEB_URL: z.string().default('http://localhost:3000'),
  /** This API as the browser reaches it (Google's redirect address). */
  API_PUBLIC_URL: z.string().default('http://localhost:4000'),
  /** Share the cookie with sibling subdomains (".openpdfeditor.com"); empty: this host only. */
  COOKIE_DOMAIN: z.string().default(''),
  COOKIE_SECURE: flag(prod),
  SESSION_DAYS: z.coerce.number().int().min(1).default(30),

  /** smtp(s)://user:pass@host:port; empty prints emails to the log instead. */
  SMTP_URL: z.string().default(''),
  MAIL_FROM: z.string().default('OpenPDFEditor <hello@openpdfeditor.com>'),
  /** GET /auth/dev/outbox lists sent emails (tests). Never on in production. */
  DEV_OUTBOX: flag(false),
  /** Sign-in emails per address and per IP per hour. */
  EMAIL_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(5),

  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),

  /** Used until a value is stored with the settings command. */
  PAYWALL_MODE: z.enum(PAYWALL_MODES).default('off'),
  PAYWALL_ENDS_AT: z.string().default(''),

  /** `paddle`, or `fake` for local work and tests (a pretend checkout page). */
  BILLING_PROVIDER: z.enum(['paddle', 'fake']).default(prod ? 'paddle' : 'fake'),
  PADDLE_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  /** Overrides the Paddle API address (tests). */
  PADDLE_API_URL: z.string().default(''),
  PADDLE_API_KEY: z.string().default(''),
  /** The webhook destination's secret key; also signs the fake provider's events. */
  PADDLE_WEBHOOK_SECRET: z.string().default(prod ? '' : 'dev-webhook-secret'),
  /** Paddle price ids (pri_...) for each paid plan and interval. */
  BILLING_PRICE_PRO_MONTH: z.string().default('pri_pro_month'),
  BILLING_PRICE_PRO_YEAR: z.string().default('pri_pro_year'),
});

export type AccountsConfig = ReturnType<typeof loadAccountsConfig>;

export function loadAccountsConfig(env: Record<string, string | undefined> = process.env) {
  const e = schema.parse(env);
  if (prod && e.DEV_OUTBOX) throw new Error('DEV_OUTBOX must be off in production');
  const apiUrl =
    e.PADDLE_API_URL ||
    (e.PADDLE_ENV === 'production' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com');
  return {
    webUrl: e.WEB_URL.replace(/\/$/, ''),
    apiPublicUrl: e.API_PUBLIC_URL.replace(/\/$/, ''),
    cookieDomain: e.COOKIE_DOMAIN || undefined,
    cookieSecure: e.COOKIE_SECURE,
    sessionDays: e.SESSION_DAYS,
    smtpUrl: e.SMTP_URL,
    mailFrom: e.MAIL_FROM,
    devOutbox: e.DEV_OUTBOX,
    emailLimitPerHour: e.EMAIL_LIMIT_PER_HOUR,
    google: e.GOOGLE_CLIENT_ID
      ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET }
      : null,
    paywallDefault: { mode: e.PAYWALL_MODE, endsAt: e.PAYWALL_ENDS_AT || null },
    billing: {
      provider: e.BILLING_PROVIDER,
      paddleApiUrl: apiUrl,
      paddleApiKey: e.PADDLE_API_KEY,
      paddleEnv: e.PADDLE_ENV,
      webhookSecret: e.PADDLE_WEBHOOK_SECRET,
      prices: {
        pro: { month: e.BILLING_PRICE_PRO_MONTH, year: e.BILLING_PRICE_PRO_YEAR },
      },
    },
  };
}
