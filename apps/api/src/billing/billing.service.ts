import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { UserRow } from '@ope/jobs/server';
import { Services } from '../services';
import { FakeProvider } from './fake.provider';
import { paddleEvent, sign, subscriptionUpdate, verifySignature } from './paddle-events';
import { PaddleProvider, type BillingProvider } from './providers';

export type WebhookResult = 'applied' | 'ignored' | 'duplicate';

@Injectable()
export class BillingService {
  private readonly log = new Logger('Billing');
  readonly provider: BillingProvider;

  constructor(private readonly s: Services) {
    const cfg = s.accountsConfig;
    this.provider =
      cfg.billing.provider === 'paddle'
        ? new PaddleProvider(cfg)
        : new FakeProvider(cfg, s.redis, (type, data) => this.emitFake(type, data));
  }

  get fake(): FakeProvider | null {
    return this.provider instanceof FakeProvider ? this.provider : null;
  }

  /** Paddle price id → plan id. */
  private priceMap(): Record<string, string> {
    const p = this.s.accountsConfig.billing.prices.pro;
    return { [p.month]: 'pro', [p.year]: 'pro' };
  }

  priceId(plan: 'pro', interval: 'month' | 'year'): string {
    return this.s.accountsConfig.billing.prices[plan][interval];
  }

  /** True when checkout can work (Paddle needs its key; the fake always can). */
  get canBuy(): boolean {
    const b = this.s.accountsConfig.billing;
    return b.provider === 'fake' || !!(b.paddleApiKey && b.webhookSecret);
  }

  /**
   * Checks the signature and freshness, refuses an event id seen before, and
   * applies subscription events to the user they belong to.
   */
  async handleWebhook(raw: string, signature: string | undefined): Promise<WebhookResult> {
    const secret = this.s.accountsConfig.billing.webhookSecret;
    if (!verifySignature(raw, signature, secret))
      throw new HttpException({ error: 'bad-signature' }, 401);
    let event;
    try {
      event = paddleEvent.parse(JSON.parse(raw));
    } catch {
      throw new HttpException({ error: 'bad-event' }, 400);
    }
    if (!(await this.s.accounts.firstSeen(`paddle:${event.event_id}`))) return 'duplicate';

    const parsed = subscriptionUpdate(event, this.priceMap());
    if (!parsed) return 'ignored';
    const { update } = parsed;
    const user =
      (parsed.userId ? await this.s.accounts.userById(parsed.userId) : undefined) ??
      (await this.s.accounts.userBySubscription(update.subscriptionId));
    if (!user) {
      this.log.warn(`No user for subscription ${update.subscriptionId}`);
      return 'ignored';
    }
    // An old subscription's last word must not replace a newer, live one.
    if (
      user.subscriptionId &&
      user.subscriptionId !== update.subscriptionId &&
      user.subscriptionStatus !== 'canceled' &&
      update.status === 'canceled'
    )
      return 'ignored';
    return (await this.s.accounts.applySubscription(user.id, update)) ? 'applied' : 'ignored';
  }

  private async emitFake(type: string, data: unknown) {
    const raw = JSON.stringify({
      event_id: `evt_fake_${crypto.randomUUID()}`,
      event_type: type,
      occurred_at: new Date().toISOString(),
      notification_id: `ntf_fake_${crypto.randomUUID()}`,
      data,
    });
    await this.handleWebhook(raw, sign(raw, this.s.accountsConfig.billing.webhookSecret));
  }

  async cancel(user: UserRow) {
    await this.provider.cancelAtPeriodEnd(user);
    if (this.provider.name === 'paddle')
      // Show it straight away; the webhook that follows says the same.
      await this.s.accounts.applySubscription(user.id, {
        customerId: user.billingCustomerId,
        subscriptionId: user.subscriptionId!,
        plan: user.subscriptionPlan ?? 'pro',
        interval: user.subscriptionInterval,
        status: user.subscriptionStatus ?? 'active',
        periodEnd: user.periodEnd,
        cancelAtPeriodEnd: true,
        at: user.subscriptionUpdatedAt ?? new Date(0),
      });
  }
}
