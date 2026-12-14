import { QUEUES, type QueueName } from '@ope/jobs';
import {
  createDb,
  JobsRepo,
  loadConfig,
  makeQueue,
  redisConnection,
  Storage,
  sweep,
  SWEEP_QUEUE,
  type QueueJobData,
} from '@ope/jobs/server';
import * as Sentry from '@sentry/node';
import { Worker } from 'bullmq';
import { flushSentry, initSentry, observeJob, startMetrics } from './observe.js';
import { onFailed, processJob, type Deps } from './process.js';

initSentry();
const config = loadConfig();
const names = (process.env.QUEUES ?? 'fast,convert,sweep')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
for (const n of names)
  if (n !== SWEEP_QUEUE && !QUEUES.includes(n as QueueName)) throw new Error(`Unknown queue ${n}`);

const repo = new JobsRepo(createDb(config.databaseUrl));
const storage = new Storage(config.s3);
const deps: Deps = {
  repo,
  storage,
  env: { maxPages: config.maxPages, convertTimeoutMs: config.convertTimeoutMs },
  holdMs: Number(process.env.OPE_TEST_HOLD_MS ?? 0) || undefined,
};
const concurrency = Number(process.env.CONCURRENCY ?? 2);
const workers: Worker[] = [];

for (const name of names.filter((n) => n !== SWEEP_QUEUE)) {
  const w = new Worker<QueueJobData>(
    name,
    (job) => observeJob(name, job, () => processJob(job, deps)),
    {
      connection: redisConnection(config.redisUrl),
      concurrency,
      // A crashed worker stops renewing its lock; after lockMs the job goes back to the queue.
      lockDuration: config.lockMs,
      stalledInterval: config.lockMs,
      maxStalledCount: 2,
    },
  );
  w.on('failed', (job, err) => {
    console.error(`job ${job?.data.jobId} failed: ${err.message}`);
    // A stall means a worker died mid-job (crash, out of memory): worth a report.
    if (/stalled/i.test(err.message)) Sentry.captureException(err, { tags: { queue: name } });
    void onFailed(job, err, repo).catch((e) => console.error(e));
  });
  w.on('error', (e) => {
    console.error(`queue ${name}: ${e.message}`);
    Sentry.captureException(e, { tags: { queue: name } });
  });
  workers.push(w);
}

if (names.includes(SWEEP_QUEUE)) {
  const every = Number(process.env.SWEEP_EVERY_MS ?? 5 * 60_000);
  const queue = makeQueue(SWEEP_QUEUE, config.redisUrl);
  await queue.upsertJobScheduler('sweep', { every }, { name: 'sweep' });
  await queue.close();
  const w = new Worker(
    SWEEP_QUEUE,
    async () => {
      const r = await sweep(repo, storage, config.fileTtlSeconds);
      if (r.jobs || r.strayFiles) console.log(`sweep: ${r.jobs} jobs, ${r.strayFiles} stray files`);
    },
    { connection: redisConnection(config.redisUrl), concurrency: 1 },
  );
  w.on('error', (e) => console.error(`sweep: ${e.message}`));
  workers.push(w);
}

const metrics = startMetrics(Number(process.env.METRICS_PORT ?? 0));
console.log(`worker ready: ${names.join(', ')}`);

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await Promise.all(workers.map((w) => w.close()));
  metrics?.close();
  await flushSentry();
  storage.destroy();
  await repo.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
