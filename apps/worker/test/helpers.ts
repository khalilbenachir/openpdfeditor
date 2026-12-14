/**
 * Integration helpers: they need Postgres, Redis and storage (`docker compose up
 * -d postgres redis storage`) and run only with INTEGRATION=1. They use their
 * own Redis database so a worker started by `pnpm dev` does not take their jobs.
 */
import { SERVER_TOOLS, type ServerTool } from '@ope/jobs';
import {
  createDb,
  inputKey,
  JobsRepo,
  loadConfig,
  makeQueue,
  migrateDb,
  Storage,
  type StoredFile,
} from '@ope/jobs/server';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const integration = !!process.env.INTEGRATION;

export const env = {
  ...process.env,
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/7',
};
export const config = loadConfig(env);

export async function connect() {
  const repo = new JobsRepo(createDb(config.databaseUrl));
  await migrateDb(repo.db);
  const storage = new Storage(config.s3);
  await storage.ensureBucket(config.webOrigins);
  return { repo, storage };
}

/** What the API does on create + start, without HTTP. */
export async function enqueue(
  repo: JobsRepo,
  storage: Storage,
  tool: ServerTool,
  files: { name: string; bytes: Uint8Array }[],
  options: unknown,
  ttlSeconds = 3600,
) {
  const id = randomUUID();
  const inputs: StoredFile[] = files.map((f, i) => ({
    key: inputKey(id, i),
    name: f.name,
    size: f.bytes.length,
    type: 'application/octet-stream',
  }));
  const queue = SERVER_TOOLS[tool].queue;
  await repo.create({
    id,
    tool,
    queue,
    inputs,
    ipHash: 'test',
    expiresAt: new Date(Date.now() + ttlSeconds * 1000),
  });
  for (const [i, f] of files.entries())
    await storage.put(inputs[i]!.key, f.bytes, 'application/octet-stream');
  await repo.markQueued(id);
  const q = makeQueue(queue, config.redisUrl);
  await q.add(tool, { jobId: id, tool, options }, { jobId: id });
  await q.close();
  return id;
}

const ENTRY = fileURLToPath(new URL('../dist/index.js', import.meta.url));

/** Start the built worker (`pnpm build` first) as its own process. */
export function startWorker(extra: Record<string, string>): ChildProcess & { log: () => string } {
  const child = spawn(process.execPath, [ENTRY], {
    env: { ...env, ...extra },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  child.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  return Object.assign(child, { log: () => log });
}

export async function waitFor<T>(
  fn: () => Promise<T | undefined | null | false>,
  timeoutMs: number,
  what: string,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
