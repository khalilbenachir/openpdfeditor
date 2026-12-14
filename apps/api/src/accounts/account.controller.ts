import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  saveFileBody,
  useBody,
  type Entitlements,
  type SavedFile,
  type UseResponse,
} from '@ope/billing';
import type { SavedFileRow } from '@ope/jobs/server';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { BillingService } from '../billing/billing.service';
import { Services } from '../services';
import { AuthService, deny, planOf } from './auth.service';
import { EntitlementsService } from './entitlements.service';
import { SettingsService } from './settings.service';

const MB = 1_000_000;
const fileKey = (userId: string, id: string) => `users/${userId}/${id}`;

@Controller('account')
export class AccountController {
  constructor(
    private readonly s: Services,
    private readonly auth: AuthService,
    private readonly entitlements: EntitlementsService,
    private readonly settings: SettingsService,
    private readonly billing: BillingService,
  ) {}

  /** The paywall state, this visitor's plan, limits and what they used. Signed out too. */
  @Get('entitlements')
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<Entitlements> {
    res.setHeader('cache-control', 'no-store');
    const e = await this.entitlements.current(req);
    return { paywall: e.paywall, plan: e.plan, limits: e.limits, usage: e.usage };
  }

  /** "Can this visitor download?" Asked by the browser tools before they apply changes; counts it. */
  @Post('use')
  @HttpCode(200)
  async use(@Body() body: unknown, @Req() req: Request): Promise<UseResponse> {
    const p = useBody.safeParse(body);
    if (!p.success) throw deny('bad-request', 400);
    return this.entitlements.use(req, { maxBytes: p.data.maxBytes, server: false });
  }

  /** Deletes the account, its saved files and sessions, and stops any subscription now. */
  @Delete()
  @HttpCode(204)
  async remove(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.requireUser(req);
    if (user.subscriptionId && user.subscriptionStatus !== 'canceled')
      await this.billing.provider.cancelNow(user);
    await this.s.storage.deletePrefix(`users/${user.id}/`);
    await this.s.accounts.deleteUser(user.id);
    await this.auth.endSession(req, res);
  }

  // ----- saved files -----

  private async view(f: SavedFileRow, withUrl: boolean): Promise<SavedFile> {
    return {
      id: f.id,
      name: f.name,
      size: f.size,
      type: f.type,
      createdAt: f.createdAt.toISOString(),
      url: withUrl ? await this.s.storage.downloadUrl(f.key, f.name, f.type) : undefined,
    };
  }

  @Get('files')
  async files(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('cache-control', 'no-store');
    const user = await this.auth.requireUser(req, res);
    const { plans } = await this.settings.current();
    const rows = await this.s.accounts.files(user.id);
    return {
      files: await Promise.all(rows.map((f) => this.view(f, true))),
      usedBytes: await this.s.accounts.storageUsed(user.id),
      limitBytes: plans[planOf(user)].limits.storageMb * MB,
    };
  }

  /** Step 1 of keeping a file: an upload link, if the plan has room. */
  @Post('files')
  @HttpCode(201)
  async add(@Body() body: unknown, @Req() req: Request) {
    const user = await this.auth.requireUser(req);
    const p = saveFileBody.safeParse(body);
    if (!p.success) throw deny('bad-request', 400);
    const { plans } = await this.settings.current();
    const limit = plans[planOf(user)].limits.storageMb * MB;
    if (limit === 0) throw deny('upgrade', 402);
    if ((await this.s.accounts.storageUsed(user.id)) + p.data.size > limit)
      throw deny('storage-full', 402);
    const id = randomUUID();
    const key = fileKey(user.id, id);
    await this.s.accounts.addFile({ id, userId: user.id, key, ...p.data });
    return { id, upload: await this.s.storage.uploadUrl(key, p.data.size) };
  }

  /** Step 2: the upload finished. */
  @Post('files/:id/done')
  @HttpCode(200)
  async done(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request): Promise<SavedFile> {
    const user = await this.auth.requireUser(req);
    const f = await this.s.accounts.file(user.id, id);
    if (!f) throw deny('not-found', 404);
    if ((await this.s.storage.size(f.key)) !== f.size) throw deny('not-uploaded', 409);
    return this.view((await this.s.accounts.markFileReady(user.id, id))!, false);
  }

  @Delete('files/:id')
  @HttpCode(204)
  async del(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const user = await this.auth.requireUser(req);
    const f = await this.s.accounts.deleteFile(user.id, id);
    if (!f) throw deny('not-found', 404);
    await this.s.storage.deleteKeys([f.key]);
  }
}
