import { withSentryConfig } from '@sentry/nextjs/config';
import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  // A self-contained server for the Docker image (docker/Dockerfile, target web,
  // sets NEXT_OUTPUT); `next start` keeps working for local runs and tests.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ['@ope/pdf-ops', '@ope/ui'],
  turbopack: {
    // MuPDF's WASM loader has a Node-only branch that imports "module"; the browser never runs it.
    resolveAlias: { module: { browser: './src/viewer/node-stub.ts' } },
  },
};

const config = withNextIntl(nextConfig);

// Source maps go to Sentry only when a token is given (production image builds).
export default process.env.SENTRY_AUTH_TOKEN
  ? withSentryConfig(config, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      release: { name: process.env.NEXT_PUBLIC_RELEASE },
      silent: true,
      telemetry: false,
    })
  : config;
