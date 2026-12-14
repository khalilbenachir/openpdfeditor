import { HttpException, Injectable } from '@nestjs/common';
import type { UserRow } from '@ope/jobs/server';
import type { Me, SubscriptionStatus } from '@ope/billing';
import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { Services } from '../services';

export const SESSION_COOKIE = 'ope_session';
const DAY = 86_400_000;
/** A session is pushed forward at most once a day. */
const REFRESH_AFTER = DAY;
const LINK_MINUTES = 15;

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

/** A refusal with a code the web app turns into a message. */
export function deny(error: string, status: number): HttpException {
  return new HttpException({ error }, status);
}

/** The cookie header as a map (no dependency for one header). */
export function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* a broken cookie is ignored */
    }
  }
  return out;
}

const PAYING: readonly string[] = ['active', 'trialing', 'past_due'];

/** The plan a user is on now: the paid plan while the subscription is in good standing. */
export function planOf(u: UserRow): 'basic' | 'pro' {
  return u.subscriptionPlan === 'pro' && PAYING.includes(u.subscriptionStatus ?? '')
    ? 'pro'
    : 'basic';
}

export function toMe(u: UserRow): Me {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    plan: planOf(u),
    subscription:
      u.subscriptionId && u.subscriptionPlan === 'pro'
        ? {
            plan: 'pro',
            interval:
              u.subscriptionInterval === 'year'
                ? 'year'
                : u.subscriptionInterval === 'month'
                  ? 'month'
                  : null,
            status: (u.subscriptionStatus ?? 'active') as SubscriptionStatus,
            periodEnd: u.periodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: u.cancelAtPeriodEnd,
          }
        : null,
    earlyUser: u.earlyUser,
  };
}

/** Sessions, sign-in links and the session cookie. */
@Injectable()
export class AuthService {
  constructor(private readonly s: Services) {}

  private get cfg() {
    return this.s.accountsConfig;
  }

  /** The signed-in user, or null. Pushes the session's end forward once a day. */
  async user(req: Request, res?: Response): Promise<UserRow | null> {
    const token = cookies(req)[SESSION_COOKIE];
    if (!token || token.length > 100) return null;
    const id = hashToken(token);
    const row = await this.s.accounts.session(id);
    if (!row) return null;
    const ttl = this.cfg.sessionDays * DAY;
    if (res && row.session.expiresAt.getTime() - Date.now() < ttl - REFRESH_AFTER) {
      const expires = new Date(Date.now() + ttl);
      await this.s.accounts.extendSession(id, expires);
      this.setCookie(res, token, expires);
    }
    return row.user;
  }

  async requireUser(req: Request, res?: Response): Promise<UserRow> {
    const u = await this.user(req, res);
    if (!u) throw deny('signed-out', 401);
    return u;
  }

  async startSession(res: Response, userId: string) {
    const token = newToken();
    const expires = new Date(Date.now() + this.cfg.sessionDays * DAY);
    await this.s.accounts.createSession(hashToken(token), userId, expires);
    this.setCookie(res, token, expires);
  }

  async endSession(req: Request, res: Response) {
    const token = cookies(req)[SESSION_COOKIE];
    if (token) await this.s.accounts.deleteSession(hashToken(token));
    res.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: this.cfg.cookieSecure,
      sameSite: 'lax' as const,
      domain: this.cfg.cookieDomain,
      path: '/',
    };
  }

  private setCookie(res: Response, token: string, expires: Date) {
    res.cookie(SESSION_COOKIE, token, { ...this.cookieOptions(), expires });
  }

  /** Makes a single-use link token; the email carries the token, the database its hash. */
  async createLink(email: string, next: string | null): Promise<string> {
    const token = newToken();
    const expires = new Date(Date.now() + LINK_MINUTES * 60_000);
    await this.s.accounts.createLoginToken(hashToken(token), email, next, expires);
    return token;
  }

  async useLink(token: string) {
    return this.s.accounts.useLoginToken(hashToken(token));
  }

  /** At most N per hour for each key (email address, IP). */
  async takeEmailQuota(keys: string[]) {
    const hour = Math.floor(Date.now() / 3_600_000);
    for (const k of keys) {
      const key = `ope:mail:${hashToken(k).slice(0, 32)}:${hour}`;
      const n = await this.s.redis.incr(key);
      if (n === 1) await this.s.redis.expire(key, 3600);
      if (n > this.cfg.emailLimitPerHour) throw deny('rate-limited', 429);
    }
  }
}
