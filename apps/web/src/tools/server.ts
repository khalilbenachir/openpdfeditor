/**
 * Jobs on our server: Word to PDF, and the page tools when a file is too large
 * to handle on the device. Files go straight to storage with signed links, the
 * job's progress comes as server-sent events (polling when those are blocked),
 * and the results come back as bytes, like the on-device tools give them.
 */
import {
  extractFiles,
  injectFiles,
  type ApiError,
  type ApiErrorBody,
  type CreateJobResponse,
  type JobError,
  type JobStatus,
  type ServerTool,
} from '@ope/jobs';
import { ToolError } from './client';
import type { ToolHandlers, ToolName } from './protocol';
import { getTurnstileToken } from './turnstile';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(
  /\/$/,
  '',
);

export type ServerStage = 'uploading' | 'queued' | 'running' | 'downloading';
export type ServerProgress = { stage: ServerStage; percent?: number };

/** Why a server job did not work, as the tool page explains it. */
export type ServerErrorCode =
  | 'rate-limited'
  | 'busy'
  | 'server-too-big'
  | 'server-down'
  | 'convert-failed'
  | 'timeout'
  | 'too-many-pages'
  | 'captcha'
  | 'paywall';

const API_CODES: Partial<Record<ApiError, ServerErrorCode>> = {
  'rate-limited': 'rate-limited',
  busy: 'busy',
  'too-big': 'server-too-big',
  captcha: 'captcha',
  paywall: 'paywall',
};

function jobErrorToTool(code: JobError | undefined): ToolError {
  switch (code) {
    case 'needs-password':
    case 'wrong-password':
    case 'not-pdf':
    case 'bad-image':
      return new ToolError(code, code);
    case 'convert-failed':
    case 'timeout':
    case 'too-many-pages':
      return new ToolError(code, code);
    default:
      return new ToolError('failed', code ?? 'failed');
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${API_URL}${path}`, {
      ...init,
      // The session cookie: the API checks the plan before a job.
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
  } catch {
    throw new ToolError('server-down', 'server unreachable');
  }
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as Partial<ApiErrorBody>;
    const code =
      (body.error && API_CODES[body.error]) ?? (r.status >= 500 ? 'server-down' : 'failed');
    throw new ToolError(code, body.message ?? body.error ?? `HTTP ${r.status}`);
  }
  return (await r.json()) as T;
}

function upload(
  url: string,
  headers: Record<string, string>,
  bytes: Uint8Array,
  onBytes: (n: number) => void,
): Promise<void> {
  // XHR, not fetch: fetch cannot report upload progress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new ToolError('server-down', `upload ${xhr.status}`));
    xhr.onerror = () => reject(new ToolError('server-down', 'upload failed'));
    xhr.send(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  });
}

const FINAL = new Set(['done', 'failed', 'expired']);

/** Status updates until the job ends: events first, polling if the stream breaks. */
function waitForJob(id: string, onStatus: (s: JobStatus) => void): Promise<JobStatus> {
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (s: JobStatus) => {
      if (finished) return;
      finished = true;
      resolve(s);
    };
    const poll = async () => {
      let misses = 0;
      while (!finished) {
        try {
          const s = await api<JobStatus>(`/jobs/${id}`);
          misses = 0;
          onStatus(s);
          if (FINAL.has(s.state)) return finish(s);
        } catch (e) {
          if (++misses >= 5) {
            finished = true;
            return reject(e);
          }
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    };
    if (typeof EventSource === 'undefined') return void poll();
    const es = new EventSource(`${API_URL}/jobs/${id}/events`);
    es.addEventListener('status', (e) => {
      const s = JSON.parse((e as MessageEvent<string>).data) as JobStatus;
      onStatus(s);
      if (FINAL.has(s.state)) {
        es.close();
        finish(s);
      }
    });
    es.onerror = () => {
      es.close();
      if (!finished) void poll();
    };
  });
}

export type ServerFile = { name: string; bytes: Uint8Array };

/** Upload, run and download one server job. Returns the outputs and the tool's result. */
export async function runServerJob(
  tool: ServerTool,
  options: unknown,
  files: ServerFile[],
  onProgress: (p: ServerProgress) => void,
): Promise<{ outputs: ServerFile[]; result?: unknown }> {
  const turnstileToken = await getTurnstileToken();
  const job = await api<CreateJobResponse>('/jobs', {
    method: 'POST',
    body: JSON.stringify({
      tool,
      options,
      files: files.map((f) => ({ name: f.name, size: f.bytes.length })),
      turnstileToken,
    }),
  });

  const total = files.reduce((n, f) => n + f.bytes.length, 0) || 1;
  const sent = files.map(() => 0);
  onProgress({ stage: 'uploading', percent: 0 });
  await Promise.all(
    files.map((f, i) =>
      upload(job.uploads[i]!.url, job.uploads[i]!.headers, f.bytes, (n) => {
        sent[i] = n;
        onProgress({
          stage: 'uploading',
          percent: Math.round((sent.reduce((a, b) => a + b, 0) / total) * 100),
        });
      }),
    ),
  );

  await api<JobStatus>(`/jobs/${job.id}/start`, { method: 'POST' });
  onProgress({ stage: 'queued' });
  const status = await waitForJob(job.id, (s) => {
    if (s.state === 'queued' || s.state === 'running') onProgress({ stage: s.state });
  });
  if (status.state !== 'done') throw jobErrorToTool(status.error);

  onProgress({ stage: 'downloading' });
  const outputs = await Promise.all(
    (status.outputs ?? []).map(async (o) => {
      const r = await fetch(o.url).catch(() => null);
      if (!r?.ok) throw new ToolError('server-down', 'download failed');
      return { name: o.name, bytes: new Uint8Array(await r.arrayBuffer()) };
    }),
  );
  return { outputs, result: status.result };
}

/** A name with the right extension, so the API accepts the file type. */
function nameFor(bytes: Uint8Array, i: number): string {
  const b = bytes;
  const ext =
    b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46
      ? 'pdf'
      : b[0] === 0xff && b[1] === 0xd8
        ? 'jpg'
        : b[0] === 0x89 && b[1] === 0x50
          ? 'png'
          : b[0] === 0x47 && b[1] === 0x49
            ? 'gif'
            : b[0] === 0x42 && b[1] === 0x4d
              ? 'bmp'
              : (b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d)
                ? 'tif'
                : 'pdf';
  return `file-${i + 1}.${ext}`;
}

/** Calls a page tool function on the server: the same `call` as the on-device ToolsClient. */
export class RemoteToolsClient {
  constructor(private readonly onProgress: (p: ServerProgress) => void) {}

  async call<K extends ToolName>(
    fn: K,
    ...args: Parameters<ToolHandlers[K]>
  ): Promise<ReturnType<ToolHandlers[K]>> {
    const { value, files } = extractFiles({ fn, args });
    const { outputs, result } = await runServerJob(
      'pdf-tool',
      value,
      files.map((bytes, i) => ({ name: nameFor(bytes, i), bytes })),
      this.onProgress,
    );
    return injectFiles(
      result,
      outputs.map((o) => o.bytes),
    ) as ReturnType<ToolHandlers[K]>;
  }

  /** A whole server tool (Word to PDF): files in, files out. */
  async job(tool: ServerTool, options: unknown, files: ServerFile[]): Promise<ServerFile[]> {
    return (await runServerJob(tool, options, files, this.onProgress)).outputs;
  }
}
