import { loadConfig } from '@ope/jobs/server';
import { describe, expect, it } from 'vitest';
import { loadAccountsConfig } from './accounts/accounts.config';
import { areaOf } from './metrics';
import { productionProblems } from './production';

const good = {
  TURNSTILE_SECRET: '0x4AAAA-secret',
  IP_SALT: 'a-long-random-salt-value',
  S3_ACCESS_KEY_ID: 'r2-key',
  S3_SECRET_ACCESS_KEY: 'r2-secret',
  WEB_ORIGINS: 'https://openpdfeditor.com',
  WEB_URL: 'https://openpdfeditor.com',
  COOKIE_SECURE: '1',
  BILLING_PROVIDER: 'paddle',
  PADDLE_API_KEY: 'pdl_key',
  PADDLE_WEBHOOK_SECRET: 'whsec',
  SMTP_URL: 'smtps://u:p@smtp.example.com:465',
};
const problems = (env: Record<string, string>) =>
  productionProblems(loadConfig(env), loadAccountsConfig(env));

describe('productionProblems', () => {
  it('passes a complete production setup', () => {
    expect(problems(good)).toEqual([]);
  });

  it('lists every development value left in place', () => {
    const p = problems({});
    expect(p.join('\n')).toMatch(/TURNSTILE_SECRET/);
    expect(p.join('\n')).toMatch(/IP_SALT/);
    expect(p.join('\n')).toMatch(/S3_ACCESS_KEY_ID/);
    expect(p.join('\n')).toMatch(/WEB_ORIGINS/);
    expect(p.join('\n')).toMatch(/SMTP_URL/);
  });

  it('refuses the fake billing provider and a short salt', () => {
    expect(problems({ ...good, BILLING_PROVIDER: 'fake' })).toEqual(['BILLING_PROVIDER is fake']);
    expect(problems({ ...good, IP_SALT: 'short' })).toHaveLength(1);
  });
});

describe('areaOf', () => {
  it('keeps the label set small', () => {
    expect(areaOf('/jobs/123/events')).toBe('jobs');
    expect(areaOf('/billing/webhook')).toBe('billing');
    expect(areaOf('/wp-admin.php')).toBe('other');
    expect(areaOf('/')).toBe('other');
  });
});
