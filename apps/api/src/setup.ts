import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { migrateDb } from '@ope/jobs/server';
import { json } from 'express';
import { Services } from './services';

/** Shared by main.ts and the tests: CORS, proxies, body size, and (opt-in) migrations and bucket. */
export async function setupApp(app: INestApplication, opts: { prepare?: boolean } = {}) {
  const s = app.get(Services);
  const express = app as NestExpressApplication;
  express.set('trust proxy', Number(process.env.TRUST_PROXY ?? 0));
  express.use(json({ limit: '2mb' }));
  app.enableCors({ origin: s.config.webOrigins, methods: ['GET', 'POST'], maxAge: 3600 });
  app.enableShutdownHooks();
  if (opts.prepare) {
    await migrateDb(s.repo.db);
    if (s.config.s3.createBucket) await s.storage.ensureBucket(s.config.webOrigins);
  }
}
