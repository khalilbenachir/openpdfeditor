import { Injectable } from '@nestjs/common';
import {
  createJobBody,
  extensionOf,
  FINAL_STATES,
  fileRefs,
  SERVER_TOOLS,
  type CreateJobResponse,
  type JobStatus,
  type ServerTool,
} from '@ope/jobs';
import { inputKey, type JobRow, type QueueJobData, type StoredFile } from '@ope/jobs/server';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { EntitlementsService } from '../accounts/entitlements.service';
import { MetricsService } from '../metrics';
import { Services } from '../services';
import { fail } from './errors';
import { LimitsService } from './limits.service';
import { TurnstileService } from './turnstile.service';

const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

/** Options wait here between "create" and "start" (they may hold passwords: never in Postgres). */
const optionsKey = (id: string) => `ope:opts:${id}`;

@Injectable()
export class JobsService {
  constructor(
    private readonly s: Services,
    private readonly limits: LimitsService,
    private readonly turnstile: TurnstileService,
    private readonly entitlements: EntitlementsService,
    private readonly metrics: MetricsService,
  ) {}

  /** Checks the request, counts it against the limits, and hands out upload links. */
  async create(body: unknown, req: Request): Promise<CreateJobResponse> {
    const ip = req.ip ?? 'unknown';
    const parsed = createJobBody.safeParse(body);
    if (!parsed.success) throw fail('bad-request', parsed.error.issues[0]?.message);
    const { tool, files, turnstileToken } = parsed.data;
    const spec = SERVER_TOOLS[tool];

    if (files.length < spec.minFiles || files.length > spec.maxFiles) throw fail('too-many-files');
    for (const f of files)
      if (!(spec.extensions as readonly string[]).includes(extensionOf(f.name)))
        throw fail('wrong-type', f.name);
    if (files.some((f) => f.size > spec.maxBytes)) throw fail('too-big');
    if (files.reduce((n, f) => n + f.size, 0) > spec.totalBytes) throw fail('too-big');

    const options = spec.options.safeParse(parsed.data.options ?? {});
    if (!options.success) throw fail('bad-options', options.error.issues[0]?.message);
    if (tool === 'pdf-tool') {
      // Every uploaded file is used, and only those.
      const refs = new Set(fileRefs(options.data));
      if (refs.size !== files.length || [...refs].some((i) => i >= files.length))
        throw fail('bad-options', 'file references do not match the files');
    }

    await this.turnstile.check(turnstileToken, ip);
    const ipHash = this.limits.ipHash(ip);
    await this.limits.take(ipHash);
    // The same rule the browser tools ask before a download; counts the job when it passes.
    const d = await this.entitlements.use(req, {
      maxBytes: Math.max(...files.map((f) => f.size)),
      server: true,
    });
    if (!d.ok) throw fail('paywall', d.reason);

    const id = randomUUID();
    const inputs: StoredFile[] = files.map((f, i) => ({
      key: inputKey(id, i),
      name: f.name,
      size: f.size,
      type: TYPES[extensionOf(f.name)] ?? 'application/octet-stream',
    }));
    const expiresAt = new Date(Date.now() + this.s.config.fileTtlSeconds * 1000);
    await this.s.repo.create({ id, tool, queue: spec.queue, inputs, ipHash, expiresAt });
    await this.s.redis.set(
      optionsKey(id),
      JSON.stringify(parsed.data.options ?? {}),
      'EX',
      this.s.config.fileTtlSeconds,
    );
    this.metrics.created.inc({ tool });
    const uploads = await Promise.all(inputs.map((f) => this.s.storage.uploadUrl(f.key, f.size)));
    return { id, uploads, expiresAt: expiresAt.toISOString() };
  }

  /** The files are uploaded: queue the job. */
  async start(id: string): Promise<JobStatus> {
    const row = await this.row(id);
    if (row.state !== 'uploading') throw fail('wrong-state');
    for (const f of row.inputs)
      if ((await this.s.storage.size(f.key)) !== f.size) throw fail('not-uploaded', f.name);
    const raw = await this.s.redis.getdel(optionsKey(id));
    if (raw === null) throw fail('wrong-state');
    const options = SERVER_TOOLS[row.tool].options.parse(JSON.parse(raw));
    if (!(await this.s.repo.markQueued(id))) throw fail('wrong-state');
    const data: QueueJobData = { jobId: id, tool: row.tool, options };
    await this.s.queue(row.queue).add(row.tool, data, { jobId: id });
    return this.status(id);
  }

  async status(id: string): Promise<JobStatus> {
    return this.toStatus(await this.row(id));
  }

  /** A fresh download link for output `n`. */
  async downloadUrl(id: string, n: number): Promise<string> {
    const row = await this.row(id);
    const out = row.state === 'done' ? row.outputs?.[n] : undefined;
    if (!out) throw fail('not-found');
    return this.s.storage.downloadUrl(out.key, out.name, out.type);
  }

  isFinal(s: JobStatus) {
    return FINAL_STATES.includes(s.state);
  }

  private async row(id: string): Promise<JobRow> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail('not-found');
    const row = await this.s.repo.get(id);
    if (!row) throw fail('not-found');
    return row;
  }

  private async toStatus(row: JobRow): Promise<JobStatus> {
    const status: JobStatus = {
      id: row.id,
      tool: row.tool as ServerTool,
      state: row.state,
      expiresAt: row.expiresAt.toISOString(),
    };
    if (row.state === 'failed') status.error = row.error ?? 'failed';
    if (row.state === 'done') {
      status.outputs = await Promise.all(
        (row.outputs ?? []).map(async (o) => ({
          name: o.name,
          size: o.size,
          url: await this.s.storage.downloadUrl(o.key, o.name, o.type),
        })),
      );
      if (row.result !== null) status.result = row.result;
    }
    return status;
  }
}
