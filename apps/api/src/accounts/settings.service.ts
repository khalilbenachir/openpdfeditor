import { Injectable } from '@nestjs/common';
import {
  mergePlans,
  paywallSchema,
  plansOverrideSchema,
  type Paywall,
  type Plans,
} from '@ope/billing';
import { Services } from '../services';

/**
 * How long a read of the settings is reused (SETTINGS_CACHE_MS, default 15 s).
 * A change reaches every API process within this.
 */
const CACHE_MS = Number(process.env.SETTINGS_CACHE_MS ?? 15_000);

/**
 * The paywall switch and plan overrides. Stored in Postgres so they change
 * without a deploy (`pnpm --filter api settings ...`); the environment gives
 * the starting value.
 */
@Injectable()
export class SettingsService {
  private cache?: { at: number; paywall: Paywall; plans: Plans };

  constructor(private readonly s: Services) {}

  async current(): Promise<{ paywall: Paywall; plans: Plans }> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const [pw, plans] = await Promise.all([
      this.s.accounts.setting<unknown>('paywall'),
      this.s.accounts.setting<unknown>('plans'),
    ]);
    const parsedPw = paywallSchema.safeParse(pw);
    const parsedPlans = plansOverrideSchema.safeParse(plans ?? {});
    this.cache = {
      at: Date.now(),
      paywall: parsedPw.success ? parsedPw.data : this.envPaywall(),
      plans: mergePlans(parsedPlans.success ? parsedPlans.data : null),
    };
    return this.cache;
  }

  private envPaywall(): Paywall {
    return paywallSchema.parse(this.s.accountsConfig.paywallDefault);
  }

  /** Tests and the settings command: forget the cached values. */
  forget() {
    this.cache = undefined;
  }
}
