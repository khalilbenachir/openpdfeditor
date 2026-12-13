import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ['@ope/pdf-ops', '@ope/ui'],
  turbopack: {
    // MuPDF's WASM loader has a Node-only branch that imports "module"; the browser never runs it.
    resolveAlias: { module: { browser: './src/viewer/node-stub.ts' } },
  },
};

export default withNextIntl(nextConfig);
