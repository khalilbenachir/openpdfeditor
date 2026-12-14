import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/server/db.ts', './src/server/accounts.ts'],
  out: './drizzle',
});
