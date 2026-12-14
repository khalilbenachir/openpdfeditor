import { JOB_ERRORS, type JobError } from '@ope/jobs';
import {
  outputKey,
  type JobsRepo,
  type QueueJobData,
  type Storage,
  type StoredFile,
} from '@ope/jobs/server';
import { UnrecoverableError, type Job } from 'bullmq';
import { setTimeout as sleep } from 'node:timers/promises';
import { JobFailure, runTool, type ToolEnv } from './tools.js';

export type Deps = { repo: JobsRepo; storage: Storage; env: ToolEnv; holdMs?: number };

/** One BullMQ job: load the inputs, run the tool, store the outputs, mark the job done. */
export async function processJob(job: Job<QueueJobData>, deps: Deps): Promise<void> {
  const { jobId, tool, options } = job.data;
  const row = await deps.repo.markRunning(jobId);
  if (!row) return; // expired or already finished: nothing to do
  const inputs = await Promise.all(row.inputs.map((f) => deps.storage.get(f.key)));
  // Tests: hold the job so a crash can be simulated while it runs.
  if (deps.holdMs) await sleep(deps.holdMs);
  let run;
  try {
    run = await runTool(tool, options, inputs, row.inputs, deps.env);
  } catch (e) {
    if (e instanceof JobFailure) throw new UnrecoverableError(e.code);
    throw e;
  }
  const outputs: StoredFile[] = [];
  for (const [i, o] of run.outputs.entries()) {
    const key = outputKey(jobId, i);
    await deps.storage.put(key, o.bytes, o.type);
    outputs.push({ key, name: o.name, size: o.bytes.length, type: o.type });
  }
  await deps.repo.markDone(jobId, outputs, run.result);
}

/**
 * After a failed attempt: back to `queued` when BullMQ will retry, else `failed`
 * with the reason the web page shows. Also called for jobs that stalled too often.
 */
export async function onFailed(job: Job<QueueJobData> | undefined, err: Error, repo: JobsRepo) {
  if (!job) return;
  const attempts = job.opts.attempts ?? 1;
  const final =
    err instanceof UnrecoverableError ||
    err.name === 'UnrecoverableError' ||
    job.attemptsMade >= attempts ||
    /stalled/i.test(err.message);
  if (!final) return repo.markRequeued(job.data.jobId);
  const code: JobError = (JOB_ERRORS as readonly string[]).includes(err.message)
    ? (err.message as JobError)
    : /timeout|took more than/i.test(err.message)
      ? 'timeout'
      : 'failed';
  await repo.markFailed(job.data.jobId, code);
}
