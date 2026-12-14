import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Services } from '../services';
import { fail } from './errors';

/** Redis key that, when set, turns every server job off (`redis-cli set ope:server-jobs:off 1`). */
export const OFF_KEY = 'ope:server-jobs:off';

/** Per-IP rate limit, the daily budget for everyone, and the off switch. */
@Injectable()
export class LimitsService {
  constructor(private readonly s: Services) {}

  ipHash(ip: string): string {
    return createHash('sha256').update(`${this.s.config.ipSalt}:${ip}`).digest('hex').slice(0, 32);
  }

  /** Counts one server job for this IP and for today; throws when a limit is reached. */
  async take(ipHash: string, now = Date.now()) {
    const { redis, config } = this.s;
    if (config.dailyJobBudget === 0 || (await redis.exists(OFF_KEY))) throw fail('busy');
    const hour = Math.floor(now / 3_600_000);
    const day = new Date(now).toISOString().slice(0, 10);
    const ipKey = `ope:rl:${ipHash}:${hour}`;
    const dayKey = `ope:budget:${day}`;
    const r = await redis
      .multi()
      .incr(ipKey)
      .expire(ipKey, 3600)
      .incr(dayKey)
      .expire(dayKey, 2 * 86_400)
      .exec();
    const perIp = Number(r?.[0]?.[1] ?? 0);
    const today = Number(r?.[2]?.[1] ?? 0);
    if (perIp > config.rateLimitPerHour) throw fail('rate-limited');
    if (today > config.dailyJobBudget) throw fail('busy');
  }
}
