import type { JobsRepo } from '@ope/jobs/server';
import { UnrecoverableError, type Job } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { onFailed } from './process.js';
import { pdfOpsCode } from './tools.js';

function fakeRepo() {
  return { markFailed: vi.fn(), markRequeued: vi.fn() } as unknown as JobsRepo & {
    markFailed: ReturnType<typeof vi.fn>;
    markRequeued: ReturnType<typeof vi.fn>;
  };
}
const job = (attemptsMade: number) =>
  ({ data: { jobId: 'j' }, opts: { attempts: 2 }, attemptsMade }) as unknown as Job;

describe('onFailed', () => {
  it('requeues while a retry is left', async () => {
    const repo = fakeRepo();
    await onFailed(job(1), new Error('boom'), repo);
    expect(repo.markRequeued).toHaveBeenCalledWith('j');
    expect(repo.markFailed).not.toHaveBeenCalled();
  });

  it('fails at once with the reason of an unrecoverable error', async () => {
    const repo = fakeRepo();
    await onFailed(job(1), new UnrecoverableError('wrong-password'), repo);
    expect(repo.markFailed).toHaveBeenCalledWith('j', 'wrong-password');
  });

  it('fails after the last attempt, and after too many stalls', async () => {
    const repo = fakeRepo();
    await onFailed(job(2), new Error('soffice took more than 120000 ms'), repo);
    expect(repo.markFailed).toHaveBeenLastCalledWith('j', 'timeout');
    await onFailed(job(0), new Error('job stalled more than allowable limit'), repo);
    expect(repo.markFailed).toHaveBeenLastCalledWith('j', 'failed');
  });
});

describe('pdfOpsCode', () => {
  it('reads pdf-ops messages', () => {
    expect(pdfOpsCode('This file is password protected')).toBe('needs-password');
    expect(pdfOpsCode('Wrong password')).toBe('wrong-password');
    expect(pdfOpsCode('Not a PDF file')).toBe('not-pdf');
    expect(pdfOpsCode('Picture 2 cannot be read')).toBe('bad-image');
    expect(pdfOpsCode('out of memory')).toBeNull();
  });
});
