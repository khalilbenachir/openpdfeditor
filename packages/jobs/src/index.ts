/**
 * The server job pipeline as the web app, the API and the workers all see it:
 * which tools run on the server, their limits, job states, and how a tool call
 * that holds file bytes travels as JSON. Safe in the browser (no Node imports).
 */
import { z } from 'zod';

export const MB = 1_000_000;

/** BullMQ queues. `fast`: pdf-ops on big files; `convert`: LibreOffice; `ocr`: later. */
export const QUEUES = ['fast', 'convert', 'ocr'] as const;
export type QueueName = (typeof QUEUES)[number];

/**
 * A job's life: the browser uploads (`uploading`), starts it (`queued`), a worker
 * takes it (`running`), then `done` or `failed`. The sweeper deletes its files an
 * hour after it was made (`expired`).
 */
export const JOB_STATES = ['uploading', 'queued', 'running', 'done', 'failed', 'expired'] as const;
export type JobState = (typeof JOB_STATES)[number];
export const FINAL_STATES: readonly JobState[] = ['done', 'failed', 'expired'];

/** Why a job failed, as the web page explains it. */
export const JOB_ERRORS = [
  'needs-password',
  'wrong-password',
  'not-pdf',
  'bad-image',
  'convert-failed',
  'timeout',
  'too-many-pages',
  'failed',
] as const;
export type JobError = (typeof JOB_ERRORS)[number];

/** Why the API refused a request. */
export const API_ERRORS = [
  'bad-request',
  'bad-options',
  'wrong-type',
  'too-big',
  'too-many-files',
  'rate-limited',
  'busy',
  'captcha',
  'not-found',
  'not-uploaded',
  'wrong-state',
  /** The paywall refused it; `message` is the reason (sign-in, upgrade, ...). */
  'paywall',
] as const;
export type ApiError = (typeof API_ERRORS)[number];

// ---------- file references inside a tool call ----------

/** A file argument in a tool call: the index of the uploaded file (or of the output file). */
export type FileRef = { $file: number };
export const fileRef = z.object({ $file: z.number().int().min(0).max(999) }).strict();

const isRef = (v: unknown): v is FileRef =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).join() === '$file';

/** Replace every byte array in `value` with a file reference; returns the arrays in order. */
export function extractFiles(value: unknown): { value: unknown; files: Uint8Array[] } {
  const files: Uint8Array[] = [];
  const walk = (v: unknown): unknown => {
    if (v instanceof Uint8Array) {
      files.push(v);
      return { $file: files.length - 1 } satisfies FileRef;
    }
    if (Array.isArray(v)) {
      // JSON turns undefined into null inside arrays; drop trailing ones (optional arguments).
      const out = v.map(walk);
      while (out.length && out[out.length - 1] === undefined) out.pop();
      return out;
    }
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .map(([k, x]) => [k, walk(x)]),
      );
    }
    return v;
  };
  return { value: walk(value), files };
}

/** The other way round: file references become the given byte arrays. */
export function injectFiles(value: unknown, files: readonly Uint8Array[]): unknown {
  if (isRef(value)) {
    const f = files[value.$file];
    if (!f) throw new Error(`Missing file ${value.$file}`);
    return f;
  }
  if (Array.isArray(value)) return value.map((v) => injectFiles(v, files));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, injectFiles(v, files)]));
  return value;
}

/** Every file index referenced in `value`. */
export function fileRefs(value: unknown, out: number[] = []): number[] {
  if (isRef(value)) out.push(value.$file);
  else if (Array.isArray(value)) for (const v of value) fileRefs(v, out);
  else if (value && typeof value === 'object')
    for (const v of Object.values(value)) fileRefs(v, out);
  return out;
}

// ---------- pdf-ops calls (large-file fallback of the browser tools) ----------

/** JSON has no undefined in arrays: optional trailing arguments may arrive as null. */
const password = z
  .string()
  .max(1000)
  .nullish()
  .transform((v) => v ?? undefined);
const page = z.number().int().min(0).max(100_000);
const pageRange = z.tuple([page, page]);
const rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
const size = z.number().positive().max(14_400);

const splitOptions = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('ranges'),
    ranges: z.array(pageRange).min(1).max(10_000),
    merge: z.boolean().optional(),
  }),
  z.object({ mode: z.literal('every'), every: z.number().int().min(1).max(100_000) }),
  z.object({ mode: z.literal('size'), maxBytes: z.number().int().min(10_000) }),
]);

const organizePage = z.union([
  z.object({ source: page, rotate: rotation.optional() }).strict(),
  z.object({ blank: z.tuple([size, size]), rotate: rotation.optional() }).strict(),
]);

const pdfToJpgOptions = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('pages'),
    dpi: z.number().int().min(36).max(600),
    quality: z.number().int().min(10).max(100).optional(),
    pages: z.array(page).max(100_000).optional(),
  }),
  z.object({ mode: z.literal('images'), minSide: z.number().int().min(1).max(10_000).optional() }),
]);

const imagesToPdfOptions = z.object({
  pageSize: z.enum(['fit', 'a4', 'letter']).optional(),
  orientation: z.enum(['auto', 'portrait', 'landscape']).optional(),
  margin: z.number().min(0).max(200).optional(),
});

/**
 * One call of a browser tool function, with file references in place of bytes.
 * The names and arguments are those of the web app's tools worker, which calls
 * the same `@ope/pdf-ops` functions as the `fast` worker.
 */
export const pdfCall = z.discriminatedUnion('fn', [
  z.object({
    fn: z.literal('merge'),
    args: z.tuple([
      z
        .array(z.object({ bytes: fileRef, password }).strict())
        .min(1)
        .max(50),
    ]),
  }),
  z.object({ fn: z.literal('split'), args: z.tuple([fileRef, splitOptions, password.optional()]) }),
  z.object({
    fn: z.literal('organize'),
    args: z.tuple([fileRef, z.array(organizePage).min(1).max(100_000), password.optional()]),
  }),
  z.object({
    fn: z.literal('compress'),
    args: z.tuple([fileRef, z.enum(['low', 'recommended', 'extreme']), password.optional()]),
  }),
  z.object({
    fn: z.literal('protect'),
    args: z.tuple([fileRef, z.string().min(1).max(1000), password.optional()]),
  }),
  z.object({ fn: z.literal('unlock'), args: z.tuple([fileRef, password.optional()]) }),
  z.object({
    fn: z.literal('pdfToJpg'),
    args: z.tuple([fileRef, pdfToJpgOptions, password.optional()]),
  }),
  z.object({
    fn: z.literal('imagesToPdf'),
    args: z.tuple([z.array(fileRef).min(1).max(200), imagesToPdfOptions]),
  }),
]);
export type PdfCall = z.output<typeof pdfCall>;
export type PdfFn = PdfCall['fn'];

// ---------- server tools ----------

export type ServerToolSpec = {
  queue: QueueName;
  /** Allowed file extensions, lower case without the dot. */
  extensions: readonly string[];
  minFiles: number;
  maxFiles: number;
  /** Largest single file. */
  maxBytes: number;
  /** All files together. */
  totalBytes: number;
  options: z.ZodType;
};

const PDF_TOOL_EXT = ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff'] as const;

export const SERVER_TOOLS = {
  'word-to-pdf': {
    queue: 'convert',
    extensions: ['docx', 'doc', 'odt', 'rtf'],
    minFiles: 1,
    maxFiles: 1,
    maxBytes: 50 * MB,
    totalBytes: 50 * MB,
    options: z.object({}).strict(),
  },
  /** The browser page tools, for files too large to handle on the device. */
  'pdf-tool': {
    queue: 'fast',
    extensions: PDF_TOOL_EXT,
    minFiles: 1,
    maxFiles: 200,
    maxBytes: 500 * MB,
    totalBytes: 1000 * MB,
    options: pdfCall,
  },
} as const satisfies Record<string, ServerToolSpec>;

export type ServerTool = keyof typeof SERVER_TOOLS;
export const SERVER_TOOL_IDS = Object.keys(SERVER_TOOLS) as ServerTool[];

export const extensionOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

// ---------- HTTP API shapes ----------

export const createJobBody = z.object({
  tool: z.enum(SERVER_TOOL_IDS as [ServerTool, ...ServerTool[]]),
  options: z.unknown().optional(),
  files: z
    .array(
      z.object({
        name: z.string().min(1).max(255),
        size: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(200),
  turnstileToken: z.string().max(4096).optional(),
});
export type CreateJobBody = z.input<typeof createJobBody>;

export type UploadTarget = {
  url: string;
  /** Headers the PUT must carry (they are part of the signature). */
  headers: Record<string, string>;
};

export type CreateJobResponse = { id: string; uploads: UploadTarget[]; expiresAt: string };

export type JobOutput = { name: string; size: number; url: string };

export type JobStatus = {
  id: string;
  tool: ServerTool;
  state: JobState;
  error?: JobError;
  /** Download links once the job is done (valid for a few minutes; ask again for fresh ones). */
  outputs?: JobOutput[];
  /** The tool function's return value, with file references to `outputs` (pdf-tool only). */
  result?: unknown;
  expiresAt: string;
};

export type ApiErrorBody = { error: ApiError; message?: string };
