import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { QUEUES } from '@ope/jobs';
import { createServer, type Server } from 'node:http';
import { collectDefaultMetrics, Counter, Gauge, Registry } from 'prom-client';
import { OFF_KEY } from './jobs/limits.service';
import { Services } from './services';

const AREAS = new Set(['jobs', 'auth', 'account', 'billing', 'health']);
/** The first path segment, from a fixed list (keeps the label set small). */
export const areaOf = (path: string) => {
  const first = path.split('/')[1] ?? '';
  return AREAS.has(first) ? first : 'other';
};

const STATES = ['waiting', 'active', 'delayed', 'prioritized', 'failed'] as const;

/**
 * Prometheus metrics on their own port (METRICS_PORT), which only the
 * monitoring network reaches: queue lengths, workers per queue, jobs created,
 * refusals, and today's share of the daily budget.
 */
@Injectable()
export class MetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Metrics');
  readonly registry = new Registry();
  private server?: Server;

  readonly created = new Counter({
    name: 'ope_jobs_created_total',
    help: 'Server jobs created (upload links handed out)',
    labelNames: ['tool'],
    registers: [this.registry],
  });

  /** By area (first path segment) and status: 429 rate-limited, 503 busy, 403 captcha... */
  readonly responses = new Counter({
    name: 'ope_http_responses_total',
    help: 'API responses by area and status code',
    labelNames: ['area', 'status'],
    registers: [this.registry],
  });

  constructor(private readonly s: Services) {
    collectDefaultMetrics({ register: this.registry, prefix: 'ope_api_' });
    const s_ = this.s;
    new Gauge({
      name: 'ope_queue_jobs',
      help: 'Jobs in each queue, by state',
      labelNames: ['queue', 'state'],
      registers: [this.registry],
      async collect() {
        for (const q of QUEUES) {
          const counts = await s_.queue(q).getJobCounts(...STATES);
          for (const st of STATES) this.set({ queue: q, state: st }, counts[st] ?? 0);
        }
      },
    });
    new Gauge({
      name: 'ope_queue_workers',
      help: 'Workers connected to each queue',
      labelNames: ['queue'],
      registers: [this.registry],
      async collect() {
        for (const q of QUEUES) this.set({ queue: q }, await s_.queue(q).getWorkersCount());
      },
    });
    new Gauge({
      name: 'ope_jobs_today',
      help: 'Server jobs counted against the daily budget today (UTC)',
      registers: [this.registry],
      async collect() {
        const day = new Date().toISOString().slice(0, 10);
        this.set(Number((await s_.redis.get(`ope:budget:${day}`)) ?? 0));
      },
    });
    new Gauge({
      name: 'ope_jobs_daily_budget',
      help: 'DAILY_JOB_BUDGET (0 = server jobs off)',
      registers: [this.registry],
      collect() {
        this.set(s_.config.dailyJobBudget);
      },
    });
    new Gauge({
      name: 'ope_server_jobs_off',
      help: '1 while the off switch (Redis key ope:server-jobs:off) is set',
      registers: [this.registry],
      async collect() {
        this.set(await s_.redis.exists(OFF_KEY));
      },
    });
  }

  onModuleInit() {
    const port = Number(process.env.METRICS_PORT ?? 0);
    if (!port) return;
    this.server = createServer((req, res) => {
      if (req.url !== '/metrics') {
        res.writeHead(404).end();
        return;
      }
      this.registry.metrics().then(
        (body) => res.writeHead(200, { 'content-type': this.registry.contentType }).end(body),
        (e: unknown) => {
          this.log.error(`metrics: ${String(e)}`);
          res.writeHead(500).end();
        },
      );
    });
    this.server.listen(port);
  }

  onModuleDestroy() {
    this.server?.close();
  }
}
