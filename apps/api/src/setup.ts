import { ForbiddenException, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { migrateDb } from '@ope/jobs/server';
import { json, raw, urlencoded, type NextFunction, type Request, type Response } from 'express';
import { Services } from './services';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Shared by main.ts and the tests: CORS (with cookies, for the site's origins),
 * a cross-site request check, body parsers, and (opt-in) migrations and bucket.
 */
export async function setupApp(app: INestApplication, opts: { prepare?: boolean } = {}) {
  const s = app.get(Services);
  const express = app as NestExpressApplication;
  const origins = s.config.webOrigins;
  // The API's own pages (the fake test checkout) post forms to it.
  const selfOrigin = new URL(s.accountsConfig.apiPublicUrl).origin;
  express.set('trust proxy', Number(process.env.TRUST_PROXY ?? 0));

  // The session cookie is SameSite=Lax, which sibling subdomains still send:
  // a request that changes something must come from the site (or carry no Origin: not a browser).
  express.use((req: Request, _res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (
      SAFE.has(req.method) ||
      req.path === '/billing/webhook' ||
      !origin ||
      origin === selfOrigin ||
      origins.includes(origin)
    )
      return next();
    next(new ForbiddenException({ error: 'bad-origin' }));
  });

  // Webhook signatures are over the exact bytes.
  express.use('/billing/webhook', raw({ type: '*/*', limit: '1mb' }));
  express.use('/billing/fake/pay', urlencoded({ extended: false, limit: '4kb' }));
  express.use(json({ limit: '2mb' }));
  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'DELETE'],
    maxAge: 3600,
  });
  app.enableShutdownHooks();
  if (opts.prepare) {
    await migrateDb(s.repo.db);
    if (s.config.s3.createBucket) await s.storage.ensureBucket(s.config.webOrigins);
  }
}
