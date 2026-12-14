import { Injectable } from '@nestjs/common';
import {
  decide,
  usagePeriod,
  type Decision,
  type Entitlements,
  type UseRequest,
} from '@ope/billing';
import type { UserRow } from '@ope/jobs/server';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { Services } from '../services';
import { AuthService, planOf } from './auth.service';
import { SettingsService } from './settings.service';

/** Applies the shared rule (`decide` in @ope/billing) to a request and counts what it lets through. */
@Injectable()
export class EntitlementsService {
  constructor(
    private readonly s: Services,
    private readonly auth: AuthService,
    private readonly settings: SettingsService,
  ) {}

  private subject(user: UserRow | null, ip: string) {
    if (user) return `u:${user.id}`;
    const h = createHash('sha256')
      .update(`${this.s.config.ipSalt}:${ip}`)
      .digest('hex')
      .slice(0, 32);
    return `ip:${h}`;
  }

  async current(req: Request, user?: UserRow | null): Promise<Entitlements & { subject: string }> {
    const u = user === undefined ? await this.auth.user(req) : user;
    const { paywall, plans } = await this.settings.current();
    const plan = u ? planOf(u) : 'guest';
    const subject = this.subject(u, req.ip ?? 'unknown');
    const { day, month } = usagePeriod();
    // While the paywall is off nothing is counted, so nothing needs reading.
    const usage =
      paywall.mode === 'on'
        ? await this.s.accounts.usage(subject, day, month)
        : { filesToday: 0, serverJobsThisMonth: 0 };
    return { paywall, plan, limits: plans[plan].limits, usage, subject };
  }

  /** Asks the rule; when allowed and the paywall is on, counts one file (and one server job). */
  async use(req: Request, request: UseRequest): Promise<Decision> {
    const e = await this.current(req);
    const d = decide({
      mode: e.paywall.mode,
      plan: e.plan,
      limits: e.limits,
      usage: e.usage,
      request,
    });
    if (d.ok && e.paywall.mode === 'on')
      await this.s.accounts.addUsage(e.subject, usagePeriod().day, request.server);
    return d;
  }
}
