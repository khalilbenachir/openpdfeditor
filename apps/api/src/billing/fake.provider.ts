import type { UserRow } from '@ope/jobs/server';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { AccountsConfig } from '../accounts/accounts.config';
import type { BillingProvider, CheckoutInput } from './providers';

/** Sends a Paddle-format event through the real webhook path (signature, replay check, update). */
export type Emit = (eventType: string, data: unknown) => Promise<void>;

type Pending = { userId: string; priceId: string; locale: string };

/**
 * A stand-in for Paddle on a developer's computer and in tests: a plain
 * "test checkout" page served by the API, and subscription events in Paddle's
 * format, signed with the webhook secret and handled like real ones.
 */
export class FakeProvider implements BillingProvider {
  readonly name = 'fake';
  constructor(
    private readonly cfg: AccountsConfig,
    private readonly redis: Redis,
    private readonly emit: Emit,
  ) {}

  private interval(priceId: string): 'month' | 'year' {
    return priceId === this.cfg.billing.prices.pro.year ? 'year' : 'month';
  }

  async checkout({ user, priceId, locale }: CheckoutInput) {
    const t = randomBytes(18).toString('base64url');
    const p: Pending = { userId: user.id, priceId, locale };
    await this.redis.set(`ope:fakecheckout:${t}`, JSON.stringify(p), 'EX', 3600);
    return `${this.cfg.apiPublicUrl}/billing/fake/checkout?t=${t}`;
  }

  async pending(t: string): Promise<Pending | null> {
    const raw = await this.redis.get(`ope:fakecheckout:${t}`);
    return raw ? (JSON.parse(raw) as Pending) : null;
  }

  /** "Pay" on the test page: the subscription starts now. */
  async pay(t: string): Promise<Pending | null> {
    const raw = await this.redis.getdel(`ope:fakecheckout:${t}`);
    if (!raw) return null;
    const p = JSON.parse(raw) as Pending;
    await this.emit(
      'subscription.created',
      this.subscription({
        id: `sub_fake_${randomUUID()}`,
        customer: `ctm_fake_${p.userId}`,
        userId: p.userId,
        priceId: p.priceId,
        status: 'active',
        cancel: false,
      }),
    );
    return p;
  }

  private subscription(o: {
    id: string;
    customer: string;
    userId: string;
    priceId: string;
    status: string;
    cancel: boolean;
  }) {
    const interval = this.interval(o.priceId);
    const end = new Date();
    if (interval === 'year') end.setUTCFullYear(end.getUTCFullYear() + 1);
    else end.setUTCMonth(end.getUTCMonth() + 1);
    return {
      id: o.id,
      status: o.status,
      customer_id: o.customer,
      custom_data: { user_id: o.userId },
      items: [{ price: { id: o.priceId, billing_cycle: { interval, frequency: 1 } } }],
      current_billing_period:
        o.status === 'canceled'
          ? null
          : { starts_at: new Date().toISOString(), ends_at: end.toISOString() },
      scheduled_change: o.cancel ? { action: 'cancel', effective_at: end.toISOString() } : null,
      canceled_at: o.status === 'canceled' ? new Date().toISOString() : null,
    };
  }

  private fromUser(user: UserRow, status: string, cancel: boolean) {
    const prices = this.cfg.billing.prices.pro;
    return this.subscription({
      id: user.subscriptionId!,
      customer: user.billingCustomerId ?? `ctm_fake_${user.id}`,
      userId: user.id,
      priceId: user.subscriptionInterval === 'year' ? prices.year : prices.month,
      status,
      cancel,
    });
  }

  async cancelAtPeriodEnd(user: UserRow) {
    if (!user.subscriptionId) return;
    await this.emit(
      'subscription.updated',
      this.fromUser(user, user.subscriptionStatus ?? 'active', true),
    );
  }

  async resume(user: UserRow) {
    if (!user.subscriptionId) return;
    await this.emit(
      'subscription.updated',
      this.fromUser(user, user.subscriptionStatus ?? 'active', false),
    );
  }

  async cancelNow(user: UserRow) {
    if (!user.subscriptionId || user.subscriptionStatus === 'canceled') return;
    await this.emit('subscription.canceled', this.fromUser(user, 'canceled', false));
  }

  async portal() {
    return null;
  }
}
