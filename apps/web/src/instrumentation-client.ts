// Browser error reports, only when NEXT_PUBLIC_SENTRY_DSN is set at build time.
// Events go through this site (tunnel), so ad blockers do not drop them; they
// carry the error and its stack, never the user's files, cookies or IP.
import * as Sentry from '@sentry/nextjs';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn)
  Sentry.init({
    dsn,
    tunnel: true,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? 'production',
    release: process.env.NEXT_PUBLIC_RELEASE || undefined,
    tracesSampleRate: 0,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    // Noise from browser extensions and old browsers, not from our code.
    ignoreErrors: ['ResizeObserver loop', 'Non-Error promise rejection captured'],
    denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-web-extension:\/\//],
  });

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
