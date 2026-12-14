/**
 * The one entitlement rule. The web app asks it before a tool applies its
 * changes or the editor saves, and the API asks it before a server job and
 * before counting a download. Both call this function, so they cannot disagree.
 */
import type { Limits, PaywallMode, PlanId } from './plans.js';

const MB = 1_000_000;

export type Usage = {
  /** Downloads and server jobs today (UTC). */
  filesToday: number;
  /** Server jobs this calendar month (UTC). */
  serverJobsThisMonth: number;
};

export type UseRequest = {
  /** Largest input file in bytes. */
  maxBytes: number;
  /** True for a job that runs on the server. */
  server: boolean;
};

/** Why a request was refused; the web app shows a message and a next step for each. */
export const DENIALS = ['sign-in', 'upgrade', 'too-big', 'daily-limit', 'monthly-limit'] as const;
export type Denial = (typeof DENIALS)[number];

export type Decision = { ok: true } | { ok: false; reason: Denial };

export function decide(input: {
  mode: PaywallMode;
  plan: PlanId;
  limits: Limits;
  usage: Usage;
  request: UseRequest;
}): Decision {
  const { mode, plan, limits, usage, request } = input;
  if (mode !== 'on') return { ok: true };
  // Guests get a sign-in prompt for anything their limits do not cover.
  const no = (reason: Denial): Decision => ({
    ok: false,
    reason: plan === 'guest' ? 'sign-in' : reason,
  });

  if (request.maxBytes > limits.maxFileMb * MB) return no(plan === 'pro' ? 'too-big' : 'upgrade');
  if (limits.filesPerDay !== null && usage.filesToday >= limits.filesPerDay)
    return no(plan === 'pro' ? 'daily-limit' : 'upgrade');
  if (
    request.server &&
    limits.serverJobsPerMonth !== null &&
    usage.serverJobsThisMonth >= limits.serverJobsPerMonth
  )
    return no(plan === 'pro' ? 'monthly-limit' : 'upgrade');
  return { ok: true };
}

/** UTC day and month keys used to count usage. */
export function usagePeriod(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  return { day, month: day.slice(0, 7) };
}

export const isDenial = (v: unknown): v is Denial => (DENIALS as readonly unknown[]).includes(v);
