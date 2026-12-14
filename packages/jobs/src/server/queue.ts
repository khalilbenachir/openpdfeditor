import { Queue, type ConnectionOptions } from 'bullmq';
import type { QueueName, ServerTool } from '../index.js';

/** What a BullMQ job carries. Options (which can hold passwords) live only here, never in Postgres. */
export type QueueJobData = { jobId: string; tool: ServerTool; options: unknown };

export const SWEEP_QUEUE = 'sweep';

export function redisConnection(url: string): ConnectionOptions {
  return { url, maxRetriesPerRequest: null };
}

export function makeQueue(name: QueueName | typeof SWEEP_QUEUE, url: string) {
  return new Queue<QueueJobData>(name, {
    connection: redisConnection(url),
    defaultJobOptions: {
      // A failed attempt is retried once (a crash counts as a stall, handled apart).
      attempts: 2,
      backoff: { type: 'fixed', delay: 2000 },
      // Job data holds passwords: drop it as soon as the job ends.
      removeOnComplete: true,
      removeOnFail: true,
    },
  });
}
