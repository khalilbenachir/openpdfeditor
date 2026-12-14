import * as Sentry from '@sentry/node';
import { JOB_ERRORS } from '@ope/jobs';
import type { QueueJobData } from '@ope/jobs/server';
import type { Job } from 'bullmq';
import { createServer, type Server } from 'node:http';
import { collectDefaultMetrics, Histogram, Registry } from 'prom-client';

/**
 * Error reports (Sentry, when SENTRY_DSN is set) and Prometheus metrics (on
 * METRICS_PORT, when set) for the worker. Nothing about the files themselves
 * leaves the worker: only the tool, the queue and the error.
 */
export const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'ope_worker_' });

const duration = new Histogram({
  name: 'ope_job_duration_seconds',
  help: 'Time a worker spent on one attempt of a job',
  labelNames: ['queue', 'tool', 'result'],
  buckets: [0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300],
  registers: [registry],
});

const wait = new Histogram({
  name: 'ope_job_wait_seconds',
  help: 'Time between a job being queued and a worker starting it',
  labelNames: ['queue', 'tool'],
  buckets: [0.1, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600],
  registers: [registry],
});

/** Errors that are about the user's file (wrong password, not a PDF): not bugs. */
const userError = (e: unknown) =>
  e instanceof Error && (JOB_ERRORS as readonly string[]).includes(e.message);

export function initSentry(env: Record<string, string | undefined> = process.env) {
  if (!env.SENTRY_DSN) return false;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? 'production',
    release: env.RELEASE || undefined,
    serverName: env.QUEUES ? `worker-${env.QUEUES}` : 'worker',
    // No IPs, cookies, headers, bodies or query strings: only the error and its stack.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: 0,
  });
  return true;
}

/** Runs one attempt of a job, timing it and reporting unexpected errors. */
export async function observeJob<T>(
  queue: string,
  job: Job<QueueJobData>,
  run: () => Promise<T>,
): Promise<T> {
  const tool = job.data.tool;
  if (job.attemptsMade === 0 && job.processedOn)
    wait.observe({ queue, tool }, Math.max(0, (job.processedOn - job.timestamp) / 1000));
  const end = duration.startTimer({ queue, tool });
  try {
    const r = await run();
    end({ result: 'done' });
    return r;
  } catch (e) {
    const expected = userError(e);
    end({ result: expected ? 'rejected' : 'error' });
    if (!expected)
      Sentry.captureException(e, {
        tags: { queue, tool, attempt: String(job.attemptsMade + 1) },
      });
    throw e;
  }
}

export function startMetrics(port: number): Server | undefined {
  if (!port) return undefined;
  const server = createServer((req, res) => {
    if (req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    registry.metrics().then(
      (body) => res.writeHead(200, { 'content-type': registry.contentType }).end(body),
      () => res.writeHead(500).end(),
    );
  });
  server.listen(port);
  return server;
}

export const flushSentry = () => Sentry.flush(2000);
