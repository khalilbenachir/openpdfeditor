import type { JobsRepo } from './db.js';
import { jobPrefix, type Storage } from './storage.js';

export type SweepResult = { jobs: number; strayFiles: number };

/**
 * Delete the files of every job whose time is up and mark it expired, then
 * delete any stray file older than the time limit (an upload whose job never
 * started, or anything a crash left behind). The bucket's lifecycle rule is the
 * backup if this does not run.
 */
export async function sweep(
  repo: JobsRepo,
  storage: Storage,
  ttlSeconds: number,
  now = new Date(),
): Promise<SweepResult> {
  let count = 0;
  for (;;) {
    const rows = await repo.expiredBefore(now);
    if (!rows.length) break;
    for (const row of rows) {
      await storage.deletePrefix(jobPrefix(row.id));
      await repo.markExpired(row.id);
      count++;
    }
  }
  const cutoff = now.getTime() - ttlSeconds * 1000;
  const stray = (await storage.list('jobs/')).filter((o) => o.modified.getTime() < cutoff);
  await storage.deleteKeys(stray.map((o) => o.key));
  return { jobs: count, strayFiles: stray.length };
}
