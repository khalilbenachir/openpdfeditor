import { and, eq, inArray, lt, notInArray, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  JOB_STATES,
  type JobError,
  type JobState,
  type QueueName,
  type ServerTool,
} from '../index.js';

export type StoredFile = { key: string; name: string; size: number; type: string };

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey(),
    tool: text('tool').$type<ServerTool>().notNull(),
    queue: text('queue').$type<QueueName>().notNull(),
    state: text('state').$type<JobState>().notNull(),
    inputs: jsonb('inputs').$type<StoredFile[]>().notNull(),
    outputs: jsonb('outputs').$type<StoredFile[]>(),
    /** The tool function's return value with file references (pdf-tool). */
    result: jsonb('result'),
    error: text('error').$type<JobError>(),
    /** Times a worker started it (more than 1 after a crash or a retry). */
    attempts: integer('attempts').notNull().default(0),
    /** Salted hash, never the address itself. */
    ipHash: text('ip_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    queuedAt: timestamp('queued_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('jobs_state_expires_idx').on(t.state, t.expiresAt),
    check('jobs_state_check', sql.raw(`state in (${JOB_STATES.map((s) => `'${s}'`).join(', ')})`)),
  ],
);

export type JobRow = typeof jobs.$inferSelect;

const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));

export type Db = NodePgDatabase & { $client: pg.Pool };

export function createDb(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return drizzle(pool) as Db;
}

export async function migrateDb(db: Db) {
  await migrate(db, { migrationsFolder: MIGRATIONS });
}

/** Every change of a job's state goes through here, each guarded by the state it leaves. */
export class JobsRepo {
  constructor(readonly db: Db) {}

  async create(row: {
    id: string;
    tool: ServerTool;
    queue: QueueName;
    inputs: StoredFile[];
    ipHash: string;
    expiresAt: Date;
  }) {
    await this.db.insert(jobs).values({ ...row, state: 'uploading' });
  }

  async get(id: string): Promise<JobRow | undefined> {
    const [row] = await this.db.select().from(jobs).where(eq(jobs.id, id));
    return row;
  }

  /** uploading → queued. False when the job was not waiting for its files. */
  async markQueued(id: string): Promise<boolean> {
    const r = await this.db
      .update(jobs)
      .set({ state: 'queued', queuedAt: new Date() })
      .where(and(eq(jobs.id, id), eq(jobs.state, 'uploading')))
      .returning({ id: jobs.id });
    return r.length === 1;
  }

  /** queued (or running, after a crash) → running. Undefined when the job is gone or finished. */
  async markRunning(id: string): Promise<JobRow | undefined> {
    const [row] = await this.db
      .update(jobs)
      .set({ state: 'running', startedAt: new Date(), attempts: sql`${jobs.attempts} + 1` })
      .where(and(eq(jobs.id, id), inArray(jobs.state, ['queued', 'running'])))
      .returning();
    return row;
  }

  /** A retry will come: running → queued. */
  async markRequeued(id: string) {
    await this.db
      .update(jobs)
      .set({ state: 'queued' })
      .where(and(eq(jobs.id, id), eq(jobs.state, 'running')));
  }

  async markDone(id: string, outputs: StoredFile[], result: unknown): Promise<boolean> {
    const r = await this.db
      .update(jobs)
      .set({ state: 'done', outputs, result: result ?? null, finishedAt: new Date() })
      .where(and(eq(jobs.id, id), eq(jobs.state, 'running')))
      .returning({ id: jobs.id });
    return r.length === 1;
  }

  async markFailed(id: string, error: JobError) {
    await this.db
      .update(jobs)
      .set({ state: 'failed', error, finishedAt: new Date() })
      .where(and(eq(jobs.id, id), inArray(jobs.state, ['uploading', 'queued', 'running'])));
  }

  /** Jobs whose time is up and whose files may still exist. */
  async expiredBefore(when: Date, limit = 500): Promise<JobRow[]> {
    return this.db
      .select()
      .from(jobs)
      .where(and(lt(jobs.expiresAt, when), notInArray(jobs.state, ['expired'])))
      .limit(limit);
  }

  async markExpired(id: string) {
    await this.db.update(jobs).set({ state: 'expired', result: null }).where(eq(jobs.id, id));
  }

  async close() {
    await this.db.$client.end();
  }
}
