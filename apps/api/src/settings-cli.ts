/**
 * Change the paywall and plans without a deploy. Every API process picks the
 * change up within 15 seconds.
 *
 *   pnpm --filter api settings show
 *   pnpm --filter api settings paywall off|soft|on [--ends 2027-01-31]
 *   pnpm --filter api settings plans '{"pro":{"price":{"month":"€7"},"limits":{"maxFileMb":300}}}'
 *   pnpm --filter api settings plans reset
 *
 * Uses DATABASE_URL like the API. The plans JSON replaces the stored override
 * as a whole and is checked before it is saved.
 */
import { mergePlans, paywallSchema, plansOverrideSchema, PAYWALL_MODES } from '@ope/billing';
import { AccountsRepo, createDb, loadConfig, migrateDb } from '@ope/jobs/server';

async function main(argv: string[]) {
  const [cmd, ...rest] = argv;
  const db = createDb(loadConfig().databaseUrl);
  await migrateDb(db);
  const repo = new AccountsRepo(db);
  try {
    if (cmd === 'paywall') {
      const mode = rest[0];
      if (!(PAYWALL_MODES as readonly string[]).includes(mode ?? ''))
        throw new Error(`paywall needs one of: ${PAYWALL_MODES.join(', ')}`);
      const i = rest.indexOf('--ends');
      const value = paywallSchema.parse({ mode, endsAt: i >= 0 ? rest[i + 1] : null });
      await repo.setSetting('paywall', value);
    } else if (cmd === 'plans') {
      if (rest[0] === 'reset') await repo.deleteSetting('plans');
      else await repo.setSetting('plans', plansOverrideSchema.parse(JSON.parse(rest[0] ?? '')));
    } else if (cmd !== 'show') {
      throw new Error(
        'usage: settings show | paywall <off|soft|on> [--ends YYYY-MM-DD] | plans <json|reset>',
      );
    }
    const paywall = await repo.setting('paywall');
    const override = await repo.setting('plans');
    console.log(
      JSON.stringify(
        {
          paywall: paywall ?? '(from PAYWALL_MODE)',
          plansOverride: override ?? null,
          plans: mergePlans(plansOverrideSchema.parse(override ?? {})),
        },
        null,
        2,
      ),
    );
  } finally {
    await db.$client.end();
  }
}

main(process.argv.slice(2)).catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
