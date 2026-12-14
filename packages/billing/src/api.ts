/** Request and response shapes of the account, billing and files routes. */
import { z } from 'zod';
import type { Decision, Usage } from './entitlement.js';
import type { Interval, Limits, PaidPlan, Paywall, PlanId, Plans } from './plans.js';
import { INTERVALS, PAID_PLANS } from './plans.js';

export const LOCALES = ['en', 'fr', 'es', 'pt', 'nl', 'ar'] as const;

/** A path inside the site to return to after signing in ("/fr/account"); never another site. */
export const nextPath = z
  .string()
  .max(500)
  .regex(/^\/(?![/\\])[^\s]*$/)
  .optional();

export const emailSignInBody = z.object({
  email: z.email().max(254),
  locale: z.enum(LOCALES).default('en'),
  next: nextPath,
});

export const verifyBody = z.object({ token: z.string().min(20).max(200) });

export const useBody = z.object({
  tool: z.string().max(40),
  maxBytes: z.number().int().min(0),
  server: z.boolean().default(false),
});

export const checkoutBody = z.object({
  plan: z.enum(PAID_PLANS),
  interval: z.enum(INTERVALS),
  locale: z.enum(LOCALES).default('en'),
});

export const saveFileBody = z.object({
  name: z.string().min(1).max(255),
  size: z.number().int().min(1),
  type: z.string().max(100).default('application/pdf'),
});

export type SubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'paused' | 'canceled';

export type Me = {
  id: string;
  email: string;
  name: string | null;
  plan: PlanId;
  subscription: {
    plan: PaidPlan;
    interval: Interval | null;
    status: SubscriptionStatus;
    /** ISO time the paid period ends (renews, or ends when cancelAtPeriodEnd). */
    periodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  /** Signed up while the paywall was off. */
  earlyUser: boolean;
};

/** GET /account/entitlements */
export type Entitlements = {
  paywall: Paywall;
  plan: PlanId;
  limits: Limits;
  usage: Usage;
};

/** GET /billing/plans (public) */
export type PublicPlans = { paywall: Paywall; plans: Plans; provider: string; canBuy: boolean };

export type UseResponse = Decision;

export type SavedFile = {
  id: string;
  name: string;
  size: number;
  type: string;
  createdAt: string;
  url?: string;
};
