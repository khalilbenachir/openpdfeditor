import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { emailSignInBody, LOCALES, nextPath, verifyBody, type Me } from '@ope/billing';
import type { Request, Response } from 'express';
import { Services } from '../services';
import { AuthService, cookies, deny, toMe } from './auth.service';
import { GoogleService, OAUTH_COOKIE } from './google.service';
import { MailService } from './mail.service';
import { SettingsService } from './settings.service';

const localeOf = (v: unknown) =>
  (LOCALES as readonly string[]).includes(String(v))
    ? (String(v) as (typeof LOCALES)[number])
    : 'en';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly s: Services,
    private readonly auth: AuthService,
    private readonly mail: MailService,
    private readonly google: GoogleService,
    private readonly settings: SettingsService,
  ) {}

  private async earlyUser() {
    return (await this.settings.current()).paywall.mode !== 'on';
  }

  /** Who is signed in (null when nobody), and which ways of signing in exist. */
  @Get('me')
  async me(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: Me | null; google: boolean }> {
    res.setHeader('cache-control', 'no-store');
    const u = await this.auth.user(req, res);
    return { user: u ? toMe(u) : null, google: this.google.enabled };
  }

  /** Sends a sign-in link. Answers the same whether or not the address has an account. */
  @Post('email')
  @HttpCode(202)
  async email(@Body() body: unknown, @Req() req: Request) {
    const p = emailSignInBody.safeParse(body);
    if (!p.success) throw deny('bad-email', 400);
    const email = p.data.email.toLowerCase();
    await this.auth.takeEmailQuota([email, `ip:${req.ip ?? ''}`]);
    const token = await this.auth.createLink(email, p.data.next ?? null);
    const link = `${this.s.accountsConfig.webUrl}/${p.data.locale}/signin/verify#token=${token}`;
    await this.mail.sendSignIn(email, link, p.data.locale);
    return { sent: true };
  }

  /** The page the email links to posts the token here (a link scanner fetching the URL uses nothing). */
  @Post('email/verify')
  @HttpCode(200)
  async verify(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const p = verifyBody.safeParse(body);
    if (!p.success) throw deny('bad-link', 400);
    const link = await this.auth.useLink(p.data.token);
    if (!link) throw deny('bad-link', 400);
    const user = await this.s.accounts.upsertUser(link.email, {
      earlyUser: await this.earlyUser(),
    });
    await this.auth.startSession(res, user.id);
    return { user: toMe(user), next: link.next };
  }

  @Get('google')
  async googleStart(
    @Query('next') next: string,
    @Query('locale') locale: string,
    @Res() res: Response,
  ) {
    if (!this.google.enabled) throw new NotFoundException();
    const lc = localeOf(locale);
    const safeNext = nextPath.safeParse(next).data ?? `/${lc}/account`;
    const { url, state } = await this.google.start(safeNext, lc);
    res.cookie(OAUTH_COOKIE, state, {
      httpOnly: true,
      secure: this.s.accountsConfig.cookieSecure,
      sameSite: 'lax',
      path: '/auth/google',
      maxAge: 600_000,
    });
    res.redirect(302, url);
  }

  @Get('google/callback')
  async googleBack(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!this.google.enabled) throw new NotFoundException();
    const web = this.s.accountsConfig.webUrl;
    res.clearCookie(OAUTH_COOKIE, { path: '/auth/google' });
    const r =
      code && state ? await this.google.finish(code, state, cookies(req)[OAUTH_COOKIE]) : null;
    if (!r?.account) {
      res.redirect(302, `${web}/${r?.pending.locale ?? 'en'}/signin?error=google`);
      return;
    }
    const a = r.account;
    const user = await this.s.accounts.upsertGoogleUser(
      a.sub,
      a.email,
      a.name ?? null,
      await this.earlyUser(),
    );
    await this.auth.startSession(res, user.id);
    res.redirect(302, `${web}${r.pending.next}`);
  }

  @Post('signout')
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.endSession(req, res);
  }

  /** Sent emails, for tests. Off unless DEV_OUTBOX=1 (refused in production). */
  @Get('dev/outbox')
  outbox(@Query('to') to?: string) {
    if (!this.s.accountsConfig.devOutbox) throw new NotFoundException();
    return this.mail.outbox.filter((m) => !to || m.to === to.toLowerCase());
  }
}
