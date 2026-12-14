import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Services } from '../services';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
export const OAUTH_COOKIE = 'ope_oauth';
const TTL = 600;

const userinfo = z.object({
  sub: z.string().min(1),
  email: z.email(),
  email_verified: z.boolean(),
  name: z.string().optional(),
});

type Pending = { verifier: string; next: string; locale: string };

/** "Continue with Google": OAuth 2.0 code flow with PKCE, no library. */
@Injectable()
export class GoogleService {
  constructor(private readonly s: Services) {}

  get enabled() {
    return !!this.s.accountsConfig.google;
  }

  private get redirectUri() {
    return `${this.s.accountsConfig.apiPublicUrl}/auth/google/callback`;
  }

  /** Where to send the browser, and the state to keep in a cookie. */
  async start(next: string, locale: string): Promise<{ url: string; state: string }> {
    const g = this.s.accountsConfig.google!;
    const state = randomBytes(24).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const pending: Pending = { verifier, next, locale };
    await this.s.redis.set(`ope:oauth:${state}`, JSON.stringify(pending), 'EX', TTL);
    const q = new URLSearchParams({
      client_id: g.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return { url: `${AUTH_URL}?${q}`, state };
  }

  /** Checks the state against the cookie, swaps the code, and returns the Google account. */
  async finish(code: string, state: string, cookieState: string | undefined) {
    if (!cookieState || cookieState !== state) return null;
    const raw = await this.s.redis.getdel(`ope:oauth:${state}`);
    if (!raw) return null;
    const pending = JSON.parse(raw) as Pending;
    const g = this.s.accountsConfig.google!;
    const tr = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: g.clientId,
        client_secret: g.clientSecret,
        redirect_uri: this.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: pending.verifier,
      }),
    });
    if (!tr.ok) return { pending, account: null };
    const { access_token } = (await tr.json()) as { access_token?: string };
    if (!access_token) return { pending, account: null };
    const ur = await fetch(USERINFO_URL, { headers: { authorization: `Bearer ${access_token}` } });
    const info = userinfo.safeParse(ur.ok ? await ur.json() : null);
    if (!info.success || !info.data.email_verified) return { pending, account: null };
    return { pending, account: info.data };
  }
}
