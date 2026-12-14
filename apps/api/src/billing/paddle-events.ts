/**
 * Paddle Billing webhooks: signature check and the subscription events we use.
 *
 * Header `Paddle-Signature: ts=<unix seconds>;h1=<hex>` where h1 is
 * HMAC-SHA256(secret, `${ts}:${raw body}`). During a secret rotation the header
 * can carry several h1 values; any match is enough.
 */
import type { SubscriptionUpdate } from '@ope/jobs/server';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/** Events older than this are refused (a replayed old request). */
export const MAX_AGE_SECONDS = 300;

export function sign(raw: string, secret: string, ts = Math.floor(Date.now() / 1000)): string {
  const h1 = createHmac('sha256', secret).update(`${ts}:${raw}`).digest('hex');
  return `ts=${ts};h1=${h1}`;
}

export function verifySignature(
  raw: string,
  header: string | undefined,
  secret: string,
  now = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;
  let ts: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(';')) {
    const [k, v] = part.split('=', 2).map((x) => x?.trim());
    if (k === 'ts' && v && /^\d+$/.test(v)) ts = Number(v);
    if (k === 'h1' && v) sigs.push(v);
  }
  if (ts === null || !sigs.length) return false;
  if (Math.abs(now - ts) > MAX_AGE_SECONDS) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(`${ts}:${raw}`).digest('hex'));
  return sigs.some((s) => {
    const got = Buffer.from(s);
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

const subscription = z.object({
  id: z.string(),
  status: z.enum(['active', 'trialing', 'past_due', 'paused', 'canceled']),
  customer_id: z.string().nullish(),
  custom_data: z.record(z.string(), z.unknown()).nullish(),
  items: z
    .array(
      z.object({
        price: z.object({
          id: z.string(),
          billing_cycle: z.object({ interval: z.string() }).nullish(),
        }),
      }),
    )
    .min(1),
  current_billing_period: z.object({ ends_at: z.string() }).nullish(),
  scheduled_change: z.object({ action: z.string(), effective_at: z.string() }).nullish(),
  canceled_at: z.string().nullish(),
});

export const paddleEvent = z.object({
  event_id: z.string().min(1),
  event_type: z.string(),
  occurred_at: z.string(),
  data: z.unknown(),
});
export type PaddleEvent = z.infer<typeof paddleEvent>;

export type ParsedSubscription = {
  userId: string | null;
  update: SubscriptionUpdate;
};

/**
 * A `subscription.*` event as a row update, or null for events we ignore.
 * `prices` maps Paddle price ids to our plan ids.
 */
export function subscriptionUpdate(
  e: PaddleEvent,
  prices: Record<string, string>,
): ParsedSubscription | null {
  if (!e.event_type.startsWith('subscription.')) return null;
  const d = subscription.parse(e.data);
  const item = d.items.find((i) => prices[i.price.id]) ?? d.items[0]!;
  const interval = item.price.billing_cycle?.interval;
  const userId = typeof d.custom_data?.user_id === 'string' ? d.custom_data.user_id : null;
  const cancelling = d.scheduled_change?.action === 'cancel';
  return {
    userId,
    update: {
      customerId: d.customer_id ?? null,
      subscriptionId: d.id,
      plan: prices[item.price.id] ?? 'unknown',
      interval: interval === 'month' || interval === 'year' ? interval : null,
      status: d.status,
      periodEnd: new Date(
        (cancelling ? d.scheduled_change?.effective_at : d.current_billing_period?.ends_at) ??
          d.canceled_at ??
          e.occurred_at,
      ),
      cancelAtPeriodEnd: cancelling,
      at: new Date(e.occurred_at),
    },
  };
}
