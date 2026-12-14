// Server-side error reports for the Next.js server, and the tunnel that passes
// browser reports on to Sentry. Off unless a DSN is set.
import * as Sentry from '@sentry/nextjs';

export function register() {
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn || process.env.NEXT_RUNTIME !== 'nodejs') return;
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? 'production',
    release: process.env.NEXT_PUBLIC_RELEASE || undefined,
    serverName: 'web',
    tracesSampleRate: 0,
    integrations: [Sentry.serveTunnelIntegration()],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
  });
}

export const onRequestError = Sentry.captureRequestError;
