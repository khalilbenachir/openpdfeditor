/**
 * Plans and their limits: the one place to change them.
 *
 * These are the defaults. The API can override any of it without a release
 * (`settings` table, `pnpm --filter api settings plans ...`), and prices are
 * never read from code: the display price is a string here or in the override,
 * and what is charged is the payment provider's price, named by its id in the
 * environment (BILLING_PRICE_PRO_MONTH, BILLING_PRICE_PRO_YEAR).
 */
import { z } from 'zod';

/** `guest`: signed out. `basic`: signed in, no subscription. `pro`: paying. */
export const PLAN_IDS = ['guest', 'basic', 'pro'] as const;
export type PlanId = (typeof PLAN_IDS)[number];

/** Plans someone can buy. */
export const PAID_PLANS = ['pro'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

export const INTERVALS = ['month', 'year'] as const;
export type Interval = (typeof INTERVALS)[number];

/** `null` means no limit. */
export const limitsSchema = z.object({
  /** Downloads (browser tools) plus server jobs, per UTC day. */
  filesPerDay: z.number().int().min(0).nullable(),
  /** Largest input file, in MB (1 MB = 1,000,000 bytes). */
  maxFileMb: z.number().min(0),
  /** Server jobs (Word to PDF, big files) per calendar month. */
  serverJobsPerMonth: z.number().int().min(0).nullable(),
  /** Space for saved files, in MB; 0 means the plan cannot keep files. */
  storageMb: z.number().min(0),
});
export type Limits = z.infer<typeof limitsSchema>;

export const planSchema = z.object({
  limits: limitsSchema,
  /** What the pricing page shows; "[YOUR PRICE]" until prices are decided. */
  price: z.object({ month: z.string(), year: z.string() }).partial(),
});
export type Plan = z.infer<typeof planSchema>;
export type Plans = Record<PlanId, Plan>;

export const PRICE_PLACEHOLDER = '[YOUR PRICE]';

/** Placeholder numbers: khalil sets the real ones before the paywall goes on. */
export const DEFAULT_PLANS: Plans = {
  guest: {
    limits: { filesPerDay: 0, maxFileMb: 0, serverJobsPerMonth: 0, storageMb: 0 },
    price: {},
  },
  basic: {
    limits: { filesPerDay: 2, maxFileMb: 10, serverJobsPerMonth: 2, storageMb: 100 },
    price: {},
  },
  pro: {
    limits: { filesPerDay: null, maxFileMb: 200, serverJobsPerMonth: 500, storageMb: 5000 },
    price: { month: PRICE_PLACEHOLDER, year: PRICE_PLACEHOLDER },
  },
};

/**
 * What an override may hold: any plan, any field. Unknown keys are refused so
 * a typo does not silently do nothing.
 */
const planOverride = z
  .object({
    limits: limitsSchema.partial().strict().optional(),
    price: z.object({ month: z.string(), year: z.string() }).partial().strict().optional(),
  })
  .strict()
  .optional();
export const plansOverrideSchema = z
  .object({ guest: planOverride, basic: planOverride, pro: planOverride })
  .strict();
export type PlansOverride = z.infer<typeof plansOverrideSchema>;

export function mergePlans(
  override: PlansOverride | null | undefined,
  base = DEFAULT_PLANS,
): Plans {
  const out = structuredClone(base);
  for (const id of PLAN_IDS) {
    const o = override?.[id];
    if (!o) continue;
    out[id] = {
      limits: { ...out[id].limits, ...o.limits },
      price: { ...out[id].price, ...o.price },
    };
  }
  return out;
}

/**
 * The paywall switch.
 * - `off`: the launch window, everything open, nothing counted against anyone.
 * - `soft`: still open, with a banner giving the end date.
 * - `on`: limits enforced.
 */
export const PAYWALL_MODES = ['off', 'soft', 'on'] as const;
export type PaywallMode = (typeof PAYWALL_MODES)[number];

export const paywallSchema = z.object({
  mode: z.enum(PAYWALL_MODES),
  /** ISO date the free window ends, shown in the `soft` banner. */
  endsAt: z.iso.date().nullable().default(null),
});
export type Paywall = z.infer<typeof paywallSchema>;
