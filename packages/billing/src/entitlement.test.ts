import { describe, expect, it } from 'vitest';
import { decide, type Usage } from './entitlement.js';
import { DEFAULT_PLANS, mergePlans, plansOverrideSchema, type PlanId } from './plans.js';
import { nextPath } from './api.js';

const none: Usage = { filesToday: 0, serverJobsThisMonth: 0 };
const ask = (
  plan: PlanId,
  mode: 'off' | 'soft' | 'on',
  usage = none,
  maxBytes = 1000,
  server = false,
) =>
  decide({ mode, plan, limits: DEFAULT_PLANS[plan].limits, usage, request: { maxBytes, server } });

describe('decide', () => {
  it('lets everything through while the paywall is off or soft', () => {
    expect(ask('guest', 'off')).toEqual({ ok: true });
    expect(ask('guest', 'soft', { filesToday: 999, serverJobsThisMonth: 999 }, 1e10, true)).toEqual(
      { ok: true },
    );
  });

  it('asks guests to sign in when it is on', () => {
    expect(ask('guest', 'on')).toEqual({ ok: false, reason: 'sign-in' });
  });

  it('counts the basic plan per day, size and month', () => {
    expect(ask('basic', 'on')).toEqual({ ok: true });
    expect(ask('basic', 'on', { filesToday: 2, serverJobsThisMonth: 0 })).toEqual({
      ok: false,
      reason: 'upgrade',
    });
    expect(ask('basic', 'on', none, 11_000_000)).toEqual({ ok: false, reason: 'upgrade' });
    expect(ask('basic', 'on', { filesToday: 0, serverJobsThisMonth: 2 }, 10, true)).toEqual({
      ok: false,
      reason: 'upgrade',
    });
    expect(ask('basic', 'on', { filesToday: 0, serverJobsThisMonth: 2 }, 10, false)).toEqual({
      ok: true,
    });
  });

  it('gives pro its own reasons', () => {
    expect(ask('pro', 'on', { filesToday: 10_000, serverJobsThisMonth: 0 })).toEqual({ ok: true });
    expect(ask('pro', 'on', none, 201_000_000)).toEqual({ ok: false, reason: 'too-big' });
    expect(ask('pro', 'on', { filesToday: 0, serverJobsThisMonth: 500 }, 1, true)).toEqual({
      ok: false,
      reason: 'monthly-limit',
    });
  });
});

describe('plans override', () => {
  it('merges field by field', () => {
    const o = plansOverrideSchema.parse({
      pro: { limits: { maxFileMb: 500 }, price: { month: '€9' } },
    });
    const p = mergePlans(o);
    expect(p.pro.limits.maxFileMb).toBe(500);
    expect(p.pro.limits.serverJobsPerMonth).toBe(500);
    expect(p.pro.price).toEqual({ month: '€9', year: '[YOUR PRICE]' });
    expect(DEFAULT_PLANS.pro.limits.maxFileMb).toBe(200);
  });

  it('refuses unknown keys', () => {
    expect(plansOverrideSchema.safeParse({ pro: { limit: {} } }).success).toBe(false);
    expect(plansOverrideSchema.safeParse({ gold: {} }).success).toBe(false);
  });
});

describe('nextPath', () => {
  it('accepts site paths only', () => {
    expect(nextPath.safeParse('/fr/account').success).toBe(true);
    for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'account', '/a b'])
      expect(nextPath.safeParse(bad).success, bad).toBe(false);
  });
});
