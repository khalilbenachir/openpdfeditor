/**
 * Accounts, the paywall and billing (fake provider, Paddle's event format)
 * against real Postgres, Redis and storage. Runs only with INTEGRATION=1.
 */
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SettingsService } from '../src/accounts/settings.service';
import { BillingService } from '../src/billing/billing.service';
import { sign } from '../src/billing/paddle-events';
import { AppModule } from '../src/app.module';
import { Services } from '../src/services';
import { setupApp } from '../src/setup';

const integration = !!process.env.INTEGRATION;
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/9';
process.env.TRUST_PROXY = '1';
process.env.DEV_OUTBOX = '1';
process.env.BILLING_PROVIDER = 'fake';
process.env.PADDLE_WEBHOOK_SECRET = 'test-secret';
process.env.WEB_URL = 'http://localhost:3000';
process.env.API_PUBLIC_URL = 'http://localhost:4000';
process.env.EMAIL_LIMIT_PER_HOUR = '3';

const SITE = 'http://localhost:3000';
let n = 0;
const newEmail = () => `t${Date.now()}-${n++}@accounts.test`;

describe.skipIf(!integration)('accounts and billing (INTEGRATION=1)', () => {
  let app: INestApplication;
  let http: ReturnType<INestApplication['getHttpServer']>;
  let s: Services;

  const setPaywall = async (mode: 'off' | 'soft' | 'on') => {
    await s.accounts.setSetting('paywall', { mode, endsAt: null });
    app.get(SettingsService).forget();
  };

  /** Signs in by email and returns the cookie header. */
  const signIn = async (email = newEmail(), ip = '10.1.0.1') => {
    await request(http)
      .post('/auth/email')
      .set('Origin', SITE)
      .set('X-Forwarded-For', ip)
      .send({ email, locale: 'fr', next: '/fr/account' })
      .expect(202);
    const box = await request(http)
      .get(`/auth/dev/outbox?to=${encodeURIComponent(email)}`)
      .expect(200);
    const link = (box.body as { link: string }[]).at(-1)!.link;
    expect(link).toMatch(/^http:\/\/localhost:3000\/fr\/signin\/verify#token=/);
    const token = link.split('#token=')[1]!;
    const r = await request(http)
      .post('/auth/email/verify')
      .set('Origin', SITE)
      .send({ token })
      .expect(200);
    expect(r.body.next).toBe('/fr/account');
    const cookie = (r.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('ope_session='),
    )!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    return { cookie: cookie.split(';')[0]!, email, token };
  };

  const post = (path: string, cookie?: string) => {
    const r = request(http).post(path).set('Origin', SITE);
    return cookie ? r.set('Cookie', cookie) : r;
  };
  const me = async (cookie: string) =>
    (await request(http).get('/auth/me').set('Cookie', cookie).expect(200)).body.user;

  /** Subscribe through the fake checkout page. */
  const subscribe = async (cookie: string, interval: 'month' | 'year' = 'month') => {
    const r = await post('/billing/checkout', cookie)
      .send({ plan: 'pro', interval, locale: 'es' })
      .expect(200);
    const url = new URL(r.body.url as string);
    expect(url.pathname).toBe('/billing/fake/checkout');
    const page = await request(http)
      .get(url.pathname + url.search)
      .expect(200);
    expect(page.text).toContain('Pay (test)');
    const done = await request(http)
      .post('/billing/fake/pay')
      .set('Origin', 'http://localhost:4000')
      .type('form')
      .send({ t: url.searchParams.get('t') })
      .expect(303);
    expect(done.headers.location).toBe('http://localhost:3000/es/account?checkout=done');
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    await setupApp(app, { prepare: true });
    await app.init();
    http = app.getHttpServer();
    s = app.get(Services);
    await s.accounts.db.$client.query("delete from users where email like '%@accounts.test'");
  });
  afterAll(async () => {
    await s?.accounts.deleteSetting('paywall');
    await app?.close();
  });
  beforeEach(async () => {
    await s.redis.flushdb();
    await setPaywall('off');
  });

  describe('sign in', () => {
    it('signs in with an email link, once, and signs out', async () => {
      const { cookie, email, token } = await signIn();
      const u = await me(cookie);
      expect(u).toMatchObject({ email, plan: 'basic', subscription: null, earlyUser: true });

      // The link works only once.
      await post('/auth/email/verify').send({ token }).expect(400, { error: 'bad-link' });

      await post('/auth/signout', cookie).expect(204);
      expect(await me(cookie)).toBeNull();
    });

    it('is the same account the second time, with any letter case', async () => {
      const email = newEmail();
      const a = await signIn(email);
      const b = await signIn(email.toUpperCase());
      expect((await me(a.cookie)).id).toBe((await me(b.cookie)).id);
    });

    it('refuses a made-up token and a link to another site', async () => {
      await post('/auth/email/verify')
        .send({ token: 'x'.repeat(43) })
        .expect(400);
      await post('/auth/email').send({ email: newEmail(), next: '//evil.example' }).expect(400);
    });

    it('limits sign-in emails per address', async () => {
      const email = newEmail();
      for (let i = 0; i < 3; i++)
        await post('/auth/email').set('X-Forwarded-For', `10.2.0.${i}`).send({ email }).expect(202);
      await post('/auth/email').set('X-Forwarded-For', '10.2.0.9').send({ email }).expect(429);
    });

    it('refuses changes from another site', async () => {
      const { cookie } = await signIn();
      await request(http)
        .post('/auth/signout')
        .set('Origin', 'https://evil.example')
        .set('Cookie', cookie)
        .expect(403);
      expect(await me(cookie)).not.toBeNull();
    });

    it('marks people who join after the paywall is on as not early', async () => {
      await setPaywall('on');
      const { cookie } = await signIn();
      expect((await me(cookie)).earlyUser).toBe(false);
    });
  });

  describe('paywall', () => {
    const use = (maxBytes: number, cookie?: string, ip = '10.3.0.1') =>
      post('/account/use', cookie).set('X-Forwarded-For', ip).send({ tool: 'merge', maxBytes });

    it('lets everyone through while it is off or soft', async () => {
      for (const mode of ['off', 'soft'] as const) {
        await setPaywall(mode);
        for (let i = 0; i < 5; i++) await use(500_000_000).expect(200, { ok: true });
      }
    });

    it('asks guests to sign in when it is on', async () => {
      await setPaywall('on');
      await use(1000).expect(200, { ok: false, reason: 'sign-in' });
      const e = await request(http).get('/account/entitlements').expect(200);
      expect(e.body).toMatchObject({ paywall: { mode: 'on' }, plan: 'guest' });
    });

    it('enforces the basic plan per day and per file size', async () => {
      await setPaywall('on');
      const { cookie } = await signIn();
      await use(11_000_000, cookie).expect(200, { ok: false, reason: 'upgrade' });
      await use(1000, cookie).expect(200, { ok: true });
      await use(1000, cookie).expect(200, { ok: true });
      await use(1000, cookie).expect(200, { ok: false, reason: 'upgrade' });
      const e = await request(http).get('/account/entitlements').set('Cookie', cookie).expect(200);
      expect(e.body).toMatchObject({ plan: 'basic', usage: { filesToday: 2 } });
    });

    it('applies plan overrides from settings', async () => {
      await setPaywall('on');
      await s.accounts.setSetting('plans', { basic: { limits: { filesPerDay: 1 } } });
      app.get(SettingsService).forget();
      try {
        const { cookie } = await signIn();
        await use(1000, cookie).expect(200, { ok: true });
        await use(1000, cookie).expect(200, { ok: false, reason: 'upgrade' });
        const p = await request(http).get('/billing/plans').expect(200);
        expect(p.body.plans.basic.limits.filesPerDay).toBe(1);
      } finally {
        await s.accounts.deleteSetting('plans');
        app.get(SettingsService).forget();
      }
    });

    it('stops a guest server job when it is on', async () => {
      await setPaywall('on');
      await post('/jobs')
        .set('X-Forwarded-For', '10.3.0.7')
        .send({ tool: 'word-to-pdf', files: [{ name: 'a.docx', size: 1000 }] })
        .expect(402, { error: 'paywall', message: 'sign-in' });
    });
  });

  describe('billing', () => {
    it('subscribes, cancels, resumes; pro lifts the limits', async () => {
      await setPaywall('on');
      const { cookie } = await signIn();
      await subscribe(cookie, 'year');
      const u = await me(cookie);
      expect(u.plan).toBe('pro');
      expect(u.subscription).toMatchObject({
        plan: 'pro',
        interval: 'year',
        status: 'active',
        cancelAtPeriodEnd: false,
      });
      expect(new Date(u.subscription.periodEnd).getTime()).toBeGreaterThan(
        Date.now() + 360 * 86_400_000,
      );

      for (let i = 0; i < 5; i++)
        await post('/account/use', cookie)
          .send({ tool: 'merge', maxBytes: 100_000_000 })
          .expect(200, { ok: true });

      // Buying twice is refused.
      await post('/billing/checkout', cookie).send({ plan: 'pro', interval: 'month' }).expect(409);

      const c = await post('/billing/cancel', cookie).expect(200);
      expect(c.body).toMatchObject({ plan: 'pro', subscription: { cancelAtPeriodEnd: true } });
      const r = await post('/billing/resume', cookie).expect(200);
      expect(r.body.subscription.cancelAtPeriodEnd).toBe(false);
    });

    it('goes back to basic when the subscription ends', async () => {
      const { cookie } = await signIn();
      await subscribe(cookie);
      const user = (await s.accounts.userById((await me(cookie)).id))!;
      await app.get(BillingService).provider.cancelNow(user);
      expect((await me(cookie)).plan).toBe('basic');
    });

    it('needs a signed-in user', async () => {
      await post('/billing/checkout').send({ plan: 'pro', interval: 'month' }).expect(401);
    });
  });

  describe('webhook', () => {
    const event = (o: { id: string; userId: string; status: string; at: string; sub?: string }) =>
      JSON.stringify({
        event_id: o.id,
        event_type: 'subscription.updated',
        occurred_at: o.at,
        data: {
          id: o.sub ?? `sub_${o.userId}`,
          status: o.status,
          customer_id: 'ctm_x',
          custom_data: { user_id: o.userId },
          items: [
            { price: { id: 'pri_pro_month', billing_cycle: { interval: 'month', frequency: 1 } } },
          ],
          current_billing_period: { starts_at: o.at, ends_at: '2099-01-01T00:00:00Z' },
          scheduled_change: null,
        },
      });
    const send = (raw: string, sig?: string) => {
      const r = request(http).post('/billing/webhook').set('Content-Type', 'application/json');
      return (sig ? r.set('Paddle-Signature', sig) : r).send(raw);
    };

    it('rejects unsigned, wrongly signed and stale events', async () => {
      const { cookie } = await signIn();
      const id = (await me(cookie)).id;
      const raw = event({
        id: `evt_${id}_a`,
        userId: id,
        status: 'active',
        at: new Date().toISOString(),
      });
      await send(raw).expect(401);
      await send(raw, sign(raw, 'wrong-secret')).expect(401);
      await send(raw, sign(raw, 'test-secret', Math.floor(Date.now() / 1000) - 600)).expect(401);
      expect((await me(cookie)).plan).toBe('basic');
    });

    it('applies a signed event once and ignores a replay', async () => {
      const { cookie } = await signIn();
      const id = (await me(cookie)).id;
      const raw = event({
        id: `evt_${id}_b`,
        userId: id,
        status: 'active',
        at: new Date().toISOString(),
      });
      await send(raw, sign(raw, 'test-secret')).expect(200, { result: 'applied' });
      expect((await me(cookie)).plan).toBe('pro');
      await send(raw, sign(raw, 'test-secret')).expect(200, { result: 'duplicate' });
    });

    it('does not let an older event undo a newer one', async () => {
      const { cookie } = await signIn();
      const id = (await me(cookie)).id;
      const newer = event({
        id: `evt_${id}_n`,
        userId: id,
        status: 'active',
        at: '2030-01-02T00:00:00Z',
      });
      const older = event({
        id: `evt_${id}_o`,
        userId: id,
        status: 'canceled',
        at: '2030-01-01T00:00:00Z',
      });
      await send(newer, sign(newer, 'test-secret')).expect(200, { result: 'applied' });
      await send(older, sign(older, 'test-secret')).expect(200, { result: 'ignored' });
      expect((await me(cookie)).plan).toBe('pro');
    });
  });

  describe('saved files', () => {
    it("keeps, lists and deletes files, within the plan's space", async () => {
      const { cookie } = await signIn();
      await post('/account/files', cookie)
        .send({ name: 'big.pdf', size: 100_000_001 })
        .expect(402, { error: 'storage-full' });
      await subscribe(cookie);
      // An upload that never finishes still counts against the space.
      await post('/account/files', cookie).send({ name: 'big.pdf', size: 100_000_001 }).expect(201);

      const r = await post('/account/files', cookie)
        .send({ name: 'résumé.pdf', size: 5 })
        .expect(201);
      const { id, upload } = r.body as {
        id: string;
        upload: { url: string; headers: Record<string, string> };
      };
      await post(`/account/files/${id}/done`, cookie).expect(409);
      const put = await fetch(upload.url, {
        method: 'PUT',
        headers: upload.headers,
        body: 'hello',
      });
      expect(put.ok).toBe(true);
      await post(`/account/files/${id}/done`, cookie).expect(200);

      const list = await request(http).get('/account/files').set('Cookie', cookie).expect(200);
      expect(list.body.files).toHaveLength(1);
      expect(list.body.files[0]).toMatchObject({ id, name: 'résumé.pdf', size: 5 });
      expect(list.body.usedBytes).toBe(100_000_006);
      const got = await fetch(list.body.files[0].url as string);
      expect(await got.text()).toBe('hello');

      // Someone else cannot touch it.
      const other = await signIn();
      await request(http)
        .delete(`/account/files/${id}`)
        .set('Origin', SITE)
        .set('Cookie', other.cookie)
        .expect(404);

      await request(http)
        .delete(`/account/files/${id}`)
        .set('Origin', SITE)
        .set('Cookie', cookie)
        .expect(204);
      expect(
        (await request(http).get('/account/files').set('Cookie', cookie)).body.files,
      ).toHaveLength(0);
    });
  });

  it('deletes the account, its files and its subscription', async () => {
    const { cookie } = await signIn();
    await subscribe(cookie);
    const id = (await me(cookie)).id;
    await request(http).delete('/account').set('Origin', SITE).set('Cookie', cookie).expect(204);
    expect(await me(cookie)).toBeNull();
    expect(await s.accounts.userById(id)).toBeUndefined();
  });
});
