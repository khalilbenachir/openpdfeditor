import type { UserRow } from '@ope/jobs/server';
import { HttpException } from '@nestjs/common';
import type { AccountsConfig } from '../accounts/accounts.config';

export type CheckoutInput = { user: UserRow; priceId: string; locale: string };

/** What the API needs from a payment provider. Webhooks use Paddle's event format for both. */
export interface BillingProvider {
  readonly name: 'paddle' | 'fake';
  /** Hosted checkout address for the browser to open. */
  checkout(i: CheckoutInput): Promise<string>;
  /** Stop renewing; the plan lasts until the end of the paid period. */
  cancelAtPeriodEnd(user: UserRow): Promise<void>;
  /** Undo `cancelAtPeriodEnd` before the period ends. */
  resume(user: UserRow): Promise<void>;
  /** Stop at once (account deletion). */
  cancelNow(user: UserRow): Promise<void>;
  /** The provider's customer portal (invoices, card), or null. */
  portal(user: UserRow): Promise<string | null>;
}

const billingError = () => new HttpException({ error: 'billing-failed' }, 502);

/** Paddle Billing API (https://developer.paddle.com/api-reference). */
export class PaddleProvider implements BillingProvider {
  readonly name = 'paddle';
  constructor(private readonly cfg: AccountsConfig) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(`${this.cfg.billing.paddleApiUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.cfg.billing.paddleApiKey}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await r.json().catch(() => null)) as { data?: T } | null;
    if (!r.ok || !json?.data) {
      console.error(`Paddle ${method} ${path} failed: ${r.status} ${JSON.stringify(json)}`);
      throw billingError();
    }
    return json.data;
  }

  private async customerId(user: UserRow): Promise<string> {
    if (user.billingCustomerId) return user.billingCustomerId;
    const found = await this.call<{ id: string }[]>(
      'GET',
      `/customers?email=${encodeURIComponent(user.email)}`,
    );
    if (found[0]) return found[0].id;
    const made = await this.call<{ id: string }>('POST', '/customers', { email: user.email });
    return made.id;
  }

  async checkout({ user, priceId, locale }: CheckoutInput) {
    const customer_id = await this.customerId(user);
    const txn = await this.call<{ id: string }>('POST', '/transactions', {
      items: [{ price_id: priceId, quantity: 1 }],
      customer_id,
      custom_data: { user_id: user.id },
      collection_mode: 'automatic',
    });
    // Our checkout page loads Paddle.js, which opens the transaction named in `_ptxn`.
    return `${this.cfg.webUrl}/${locale}/checkout?_ptxn=${encodeURIComponent(txn.id)}`;
  }

  async cancelAtPeriodEnd(user: UserRow) {
    if (!user.subscriptionId) return;
    await this.call('POST', `/subscriptions/${user.subscriptionId}/cancel`, {
      effective_from: 'next_billing_period',
    });
  }

  async resume(user: UserRow) {
    if (!user.subscriptionId) return;
    await this.call('PATCH', `/subscriptions/${user.subscriptionId}`, { scheduled_change: null });
  }

  async cancelNow(user: UserRow) {
    if (!user.subscriptionId || user.subscriptionStatus === 'canceled') return;
    await this.call('POST', `/subscriptions/${user.subscriptionId}/cancel`, {
      effective_from: 'immediately',
    });
  }

  async portal(user: UserRow) {
    if (!user.billingCustomerId) return null;
    const s = await this.call<{ urls: { general: { overview: string } } }>(
      'POST',
      `/customers/${user.billingCustomerId}/portal-sessions`,
      user.subscriptionId ? { subscription_ids: [user.subscriptionId] } : {},
    );
    return s.urls.general.overview;
  }
}
