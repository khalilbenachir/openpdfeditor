// Loaded first by main.ts: Sentry has to start before NestJS and Express load.
import * as Sentry from '@sentry/nestjs';

if (process.env.SENTRY_DSN)
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? 'production',
    release: process.env.RELEASE || undefined,
    serverName: 'api',
    tracesSampleRate: 0,
    // No IPs, cookies, headers, bodies or query strings: only the error and its stack.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
  });
