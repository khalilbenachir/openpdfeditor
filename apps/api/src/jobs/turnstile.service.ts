import { HttpException, Injectable, Logger } from '@nestjs/common';
import { Services } from '../services';
import { fail } from './errors';

const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cloudflare Turnstile check. Off when TURNSTILE_SECRET is empty (local development). */
@Injectable()
export class TurnstileService {
  private readonly log = new Logger('Turnstile');
  private warned = false;

  constructor(private readonly s: Services) {}

  async check(token: string | undefined, ip: string) {
    const secret = this.s.config.turnstileSecret;
    if (!secret) {
      if (!this.warned && process.env.NODE_ENV === 'production')
        this.log.warn('TURNSTILE_SECRET is empty: server jobs are not protected');
      this.warned = true;
      return;
    }
    if (!token) throw fail('captcha');
    const body = new URLSearchParams({ secret, response: token, remoteip: ip });
    try {
      const r = await fetch(VERIFY, { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
      const data = (await r.json()) as { success?: boolean };
      if (!data.success) throw fail('captcha');
    } catch (e) {
      if (e instanceof HttpException) throw e;
      this.log.error(`Turnstile check failed: ${String(e)}`);
      throw fail('captcha');
    }
  }
}
