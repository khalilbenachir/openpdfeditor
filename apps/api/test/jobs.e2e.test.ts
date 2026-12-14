/**
 * The jobs API against real Postgres, Redis and storage (`docker compose up -d
 * postgres redis storage`). Runs only with INTEGRATION=1.
 */
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { Services } from '../src/services';
import { setupApp } from '../src/setup';

const integration = !!process.env.INTEGRATION;
// Own Redis database (no dev worker takes these jobs), and a small hourly limit.
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/8';
process.env.RATE_LIMIT_PER_HOUR = '5';
process.env.TRUST_PROXY = '1';

// Tests run from apps/api.
const docx = () => readFile(resolve('../../corpus/public/gen-word-report.docx'));

describe.skipIf(!integration)('jobs API (INTEGRATION=1)', () => {
  let app: INestApplication;
  let http: ReturnType<INestApplication['getHttpServer']>;
  let redis: import('ioredis').Redis;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    await setupApp(app, { prepare: true });
    await app.init();
    http = app.getHttpServer();
    redis = app.get(Services).redis;
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await redis.flushdb();
  });

  const create = (body: object, ip = '10.0.0.1') =>
    request(http).post('/jobs').set('X-Forwarded-For', ip).send(body);
  const word = (size: number, name = 'report.docx') => ({
    tool: 'word-to-pdf',
    files: [{ name, size }],
  });

  it('runs a job: create, upload, start, status, events', async () => {
    const bytes = await docx();
    const res = await create(word(bytes.length)).expect(201);
    const { id, uploads } = res.body as {
      id: string;
      uploads: { url: string; headers: Record<string, string> }[];
    };
    expect(uploads).toHaveLength(1);

    // Starting before the upload is refused.
    await request(http)
      .post(`/jobs/${id}/start`)
      .expect(409, { error: 'not-uploaded', message: 'report.docx' });

    // A wrong size does not get through the signed link.
    const bad = await fetch(uploads[0]!.url, {
      method: 'PUT',
      headers: uploads[0]!.headers,
      body: bytes.subarray(1),
    });
    expect(bad.ok).toBe(false);
    const put = await fetch(uploads[0]!.url, {
      method: 'PUT',
      headers: uploads[0]!.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);

    const started = await request(http).post(`/jobs/${id}/start`).expect(200);
    expect(started.body).toMatchObject({ id, tool: 'word-to-pdf', state: 'queued' });
    await request(http).post(`/jobs/${id}/start`).expect(409, { error: 'wrong-state' });

    const status = await request(http).get(`/jobs/${id}`).expect(200);
    expect(status.body.state).toBe('queued');

    // No worker here: the stream gives the current state, then the test hangs up.
    const events = await new Promise<string>((resolve, reject) => {
      let text = '';
      const req = request(http)
        .get(`/jobs/${id}/events`)
        .buffer(false)
        .parse((res, cb) => {
          res.on('data', (d: Buffer) => {
            text += d.toString();
            if (text.includes('\n\n')) {
              resolve(text);
              (res as unknown as { destroy: () => void }).destroy();
            }
          });
          res.on('error', () => cb(null, null));
        });
      req.end((e) => e && !text && reject(e));
    });
    expect(events).toContain('event: status');
    expect(events).toContain('"state":"queued"');
  });

  it('checks the request', async () => {
    await create({ tool: 'ocr', files: [{ name: 'a.pdf', size: 1 }] }).expect(400);
    await create(word(10, 'notes.txt')).expect(400, { error: 'wrong-type', message: 'notes.txt' });
    await create(word(60_000_000)).expect(413);
    await create({
      ...word(10),
      files: [
        { name: 'a.docx', size: 1 },
        { name: 'b.docx', size: 1 },
      ],
    }).expect(400, {
      error: 'too-many-files',
    });
    await create({ ...word(10), options: { anything: 1 } }).expect(400);
    // pdf-tool: every file is used, the call is one the browser tools make.
    const pdfTool = (options: unknown, n = 1) => ({
      tool: 'pdf-tool',
      options,
      files: Array.from({ length: n }, (_, i) => ({ name: `f${i}.pdf`, size: 100 })),
    });
    await create(pdfTool({ fn: 'compress', args: [{ $file: 0 }, 'low'] })).expect(201);
    await create(pdfTool({ fn: 'compress', args: [{ $file: 0 }, 'low'] }, 2)).expect(400);
    await create(pdfTool({ fn: 'compress', args: [{ $file: 3 }, 'low'] })).expect(400);
    await create(pdfTool({ fn: 'eval', args: [] })).expect(400);
    await request(http).get('/jobs/not-a-job').expect(404);
    await request(http).get('/jobs/00000000-0000-4000-8000-000000000000').expect(404);
  });

  it('limits jobs per IP per hour', async () => {
    for (let i = 0; i < 5; i++) await create(word(10), '10.0.0.2').expect(201);
    await create(word(10), '10.0.0.2').expect(429, { error: 'rate-limited' });
    await create(word(10), '10.0.0.3').expect(201);
  });

  it('can be switched off', async () => {
    await redis.set('ope:server-jobs:off', '1');
    await create(word(10)).expect(503, { error: 'busy' });
    await redis.del('ope:server-jobs:off');
    await create(word(10)).expect(201);
  });

  it('answers CORS preflights for the web app only', async () => {
    const ok = await request(http)
      .options('/jobs')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    const no = await request(http)
      .options('/jobs')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(no.headers['access-control-allow-origin']).toBeUndefined();
  });
});
