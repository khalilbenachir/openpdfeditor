import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sign, subscriptionUpdate, verifySignature, type PaddleEvent } from './paddle-events';

const secret = 'pdl_ntfset_test';
const body = '{"event_id":"evt_1"}';
const now = 1_800_000_000;

describe('verifySignature', () => {
  it('accepts a correct, fresh signature', () => {
    expect(verifySignature(body, sign(body, secret, now), secret, now)).toBe(true);
  });

  it('refuses no signature, a wrong secret, a changed body', () => {
    expect(verifySignature(body, undefined, secret, now)).toBe(false);
    expect(verifySignature(body, '', secret, now)).toBe(false);
    expect(verifySignature(body, sign(body, 'other', now), secret, now)).toBe(false);
    expect(verifySignature(body + ' ', sign(body, secret, now), secret, now)).toBe(false);
    expect(verifySignature(body, `ts=${now};h1=zz`, secret, now)).toBe(false);
    expect(verifySignature(body, sign(body, secret, now), '', now)).toBe(false);
  });

  it('refuses an old (replayed) or future timestamp', () => {
    expect(verifySignature(body, sign(body, secret, now - 301), secret, now)).toBe(false);
    expect(verifySignature(body, sign(body, secret, now + 301), secret, now)).toBe(false);
    expect(verifySignature(body, sign(body, secret, now - 299), secret, now)).toBe(true);
  });

  it('accepts any of several h1 values (secret rotation)', () => {
    const h1 = createHmac('sha256', secret).update(`${now}:${body}`).digest('hex');
    expect(verifySignature(body, `ts=${now};h1=deadbeef;h1=${h1}`, secret, now)).toBe(true);
  });
});

describe('subscriptionUpdate', () => {
  const prices = { pri_m: 'pro', pri_y: 'pro' };
  const event = (data: object, type = 'subscription.updated'): PaddleEvent => ({
    event_id: 'evt_1',
    event_type: type,
    occurred_at: '2027-01-01T10:00:00Z',
    data,
  });
  const sub = {
    id: 'sub_1',
    status: 'active',
    customer_id: 'ctm_1',
    custom_data: { user_id: 'u1' },
    items: [{ price: { id: 'pri_y', billing_cycle: { interval: 'year', frequency: 1 } } }],
    current_billing_period: { starts_at: '2027-01-01T00:00:00Z', ends_at: '2028-01-01T00:00:00Z' },
    scheduled_change: null,
  };

  it('reads plan, interval, period and owner', () => {
    expect(subscriptionUpdate(event(sub), prices)).toEqual({
      userId: 'u1',
      update: {
        customerId: 'ctm_1',
        subscriptionId: 'sub_1',
        plan: 'pro',
        interval: 'year',
        status: 'active',
        periodEnd: new Date('2028-01-01T00:00:00Z'),
        cancelAtPeriodEnd: false,
        at: new Date('2027-01-01T10:00:00Z'),
      },
    });
  });

  it('marks a scheduled cancel', () => {
    const r = subscriptionUpdate(
      event({
        ...sub,
        scheduled_change: { action: 'cancel', effective_at: '2027-06-01T00:00:00Z' },
      }),
      prices,
    );
    expect(r?.update.cancelAtPeriodEnd).toBe(true);
    expect(r?.update.periodEnd).toEqual(new Date('2027-06-01T00:00:00Z'));
  });

  it('ignores other events', () => {
    expect(subscriptionUpdate(event({}, 'transaction.completed'), prices)).toBeNull();
  });
});
