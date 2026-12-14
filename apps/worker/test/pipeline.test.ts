import { jobPrefix, type JobsRepo, type Storage } from '@ope/jobs/server';
import * as mupdf from 'mupdf';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, enqueue, integration, startWorker, waitFor } from './helpers';

const corpus = (name: string) =>
  readFile(new URL(`../../../corpus/public/${name}`, import.meta.url)).then(
    (b) => new Uint8Array(b),
  );

describe.skipIf(!integration)('worker pipeline (INTEGRATION=1)', () => {
  let repo: JobsRepo;
  let storage: Storage;

  beforeAll(async () => {
    ({ repo, storage } = await connect());
  });
  afterAll(async () => {
    storage?.destroy();
    await repo?.close();
  });

  it('a crashed worker gives the job back to the queue, and another finishes it', async () => {
    const invoice = await corpus('invoice-generated.pdf');
    const id = await enqueue(
      repo,
      storage,
      'pdf-tool',
      [
        { name: 'a.pdf', bytes: invoice },
        { name: 'b.pdf', bytes: invoice },
      ],
      {
        fn: 'merge',
        args: [[{ bytes: { $file: 0 } }, { bytes: { $file: 1 } }]],
      },
    );
    // The first worker holds the job for a long time; kill it while it runs.
    const first = startWorker({ QUEUES: 'fast', LOCK_MS: '2000', OPE_TEST_HOLD_MS: '60000' });
    await waitFor(async () => (await repo.get(id))?.state === 'running', 20_000, 'running');
    first.kill('SIGKILL');
    await new Promise((r) => first.once('exit', r));

    const second = startWorker({ QUEUES: 'fast', LOCK_MS: '2000' });
    try {
      const row = await waitFor(
        async () => {
          const r = await repo.get(id);
          return r?.state === 'done' || r?.state === 'failed' ? r : null;
        },
        30_000,
        'the second worker',
      );
      expect(row.state, second.log()).toBe('done');
      expect(row.attempts).toBe(2);
      const out = await storage.get(row.outputs![0]!.key);
      const doc = mupdf.Document.openDocument(out, 'application/pdf');
      expect(doc.countPages()).toBe(2);
    } finally {
      second.kill('SIGTERM');
      await new Promise((r) => second.once('exit', r));
    }
  }, 90_000);

  it('a file the tool cannot open fails at once, with its reason', async () => {
    const id = await enqueue(
      repo,
      storage,
      'pdf-tool',
      [{ name: 'x.pdf', bytes: new TextEncoder().encode('%PDF-not really') }],
      {
        fn: 'compress',
        args: [{ $file: 0 }, 'low'],
      },
    );
    const w = startWorker({ QUEUES: 'fast' });
    try {
      const row = await waitFor(
        async () => {
          const r = await repo.get(id);
          return r?.state === 'failed' ? r : null;
        },
        20_000,
        'failure',
      );
      expect(row.error).toBe('not-pdf');
      expect(row.attempts).toBe(1); // not retried
    } finally {
      w.kill('SIGTERM');
      await new Promise((r) => w.once('exit', r));
    }
  }, 40_000);

  it('the sweeper deletes files after the time limit (shortened) and marks jobs expired', async () => {
    const bytes = await corpus('invoice-generated.pdf');
    // A job that ends in 1 s, and a stray upload that has no job.
    const id = await enqueue(
      repo,
      storage,
      'pdf-tool',
      [{ name: 'a.pdf', bytes }],
      { fn: 'unlock', args: [{ $file: 0 }] },
      1,
    );
    await storage.put('jobs/stray/in/0', bytes, 'application/pdf');
    expect((await storage.list(jobPrefix(id))).length).toBe(1);

    const w = startWorker({ QUEUES: 'fast,sweep', FILE_TTL_SECONDS: '2', SWEEP_EVERY_MS: '500' });
    try {
      // The job runs (input + output stored), then everything goes once the time is up.
      await waitFor(async () => (await repo.get(id))?.state === 'expired', 20_000, 'expiry');
      expect(await storage.list(jobPrefix(id))).toEqual([]);
      await waitFor(
        async () => (await storage.list('jobs/stray/')).length === 0,
        10_000,
        'stray file',
      );
      expect((await repo.get(id))?.result).toBeNull();
    } finally {
      w.kill('SIGTERM');
      await new Promise((r) => w.once('exit', r));
    }
  }, 40_000);
});
