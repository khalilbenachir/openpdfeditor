// Bundles the worker with the @ope/pdf-ops TypeScript source (a just-in-time
// package). Every other package stays external and loads from node_modules.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  logLevel: 'warning',
  plugins: [
    {
      name: 'externals',
      setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (args) =>
          args.path.startsWith('@ope/pdf-ops') ? undefined : { path: args.path, external: true },
        );
      },
    },
  ],
});
