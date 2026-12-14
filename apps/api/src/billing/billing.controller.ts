import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { checkoutBody, type Me, type PublicPlans } from '@ope/billing';
import type { Request, Response } from 'express';
import { AuthService, deny, planOf, toMe } from '../accounts/auth.service';
import { SettingsService } from '../accounts/settings.service';
import { Services } from '../services';
import { BillingService } from './billing.service';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

@Controller('billing')
export class BillingController {
  constructor(
    private readonly s: Services,
    private readonly auth: AuthService,
    private readonly billing: BillingService,
    private readonly settings: SettingsService,
  ) {}

  /** Plans, limits, display prices and the paywall state, for the pricing page and the tools. */
  @Get('plans')
  async plans(@Res({ passthrough: true }) res: Response): Promise<PublicPlans> {
    res.setHeader('cache-control', 'public, max-age=60');
    const { paywall, plans } = await this.settings.current();
    return { paywall, plans, provider: this.billing.provider.name, canBuy: this.billing.canBuy };
  }

  @Post('checkout')
  @HttpCode(200)
  async checkout(@Body() body: unknown, @Req() req: Request): Promise<{ url: string }> {
    const user = await this.auth.requireUser(req);
    const p = checkoutBody.safeParse(body);
    if (!p.success) throw deny('bad-request', 400);
    if (!this.billing.canBuy) throw deny('billing-off', 503);
    if (planOf(user) === 'pro') throw deny('already-subscribed', 409);
    const url = await this.billing.provider.checkout({
      user,
      priceId: this.billing.priceId(p.data.plan, p.data.interval),
      locale: p.data.locale,
    });
    return { url };
  }

  @Post('cancel')
  @HttpCode(200)
  async cancel(@Req() req: Request): Promise<Me> {
    const user = await this.auth.requireUser(req);
    if (!user.subscriptionId || planOf(user) !== 'pro') throw deny('no-subscription', 409);
    await this.billing.cancel(user);
    return toMe((await this.s.accounts.userById(user.id))!);
  }

  @Post('resume')
  @HttpCode(200)
  async resume(@Req() req: Request): Promise<Me> {
    const user = await this.auth.requireUser(req);
    if (!user.subscriptionId || !user.cancelAtPeriodEnd) throw deny('no-subscription', 409);
    await this.billing.provider.resume(user);
    return toMe((await this.s.accounts.userById(user.id))!);
  }

  /** The provider's customer portal: invoices, payment method. */
  @Post('portal')
  @HttpCode(200)
  async portal(@Req() req: Request): Promise<{ url: string | null }> {
    const user = await this.auth.requireUser(req);
    return { url: await this.billing.provider.portal(user) };
  }

  /** Paddle notifications. The raw body is kept for the signature (see setup.ts). */
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Req() req: Request, @Headers('paddle-signature') signature?: string) {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    return { result: await this.billing.handleWebhook(raw, signature) };
  }

  // ----- the fake provider's test checkout (BILLING_PROVIDER=fake only) -----

  @Get('fake/checkout')
  async fakeCheckout(@Query('t') t: string, @Res() res: Response) {
    const fake = this.billing.fake;
    const p = fake && t ? await fake.pending(t) : null;
    if (!p) throw new NotFoundException();
    const interval = p.priceId === this.s.accountsConfig.billing.prices.pro.year ? 'year' : 'month';
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Test checkout</title>
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:system-ui,sans-serif;max-width:420px;margin:60px auto;padding:0 20px">
<h1>Test checkout</h1><p>Pro, billed every ${interval}. No money moves: this page stands in for Paddle on a development computer.</p>
<form method="post" action="/billing/fake/pay"><input type="hidden" name="t" value="${esc(t)}">
<button type="submit" style="font-size:18px;padding:12px 24px">Pay (test)</button></form></body></html>`);
  }

  @Post('fake/pay')
  async fakePay(@Body() body: { t?: string }, @Res() res: Response) {
    const fake = this.billing.fake;
    const p = fake && body?.t ? await fake.pay(String(body.t)) : null;
    if (!p) throw new NotFoundException();
    res.redirect(303, `${this.s.accountsConfig.webUrl}/${p.locale}/account?checkout=done`);
  }
}
