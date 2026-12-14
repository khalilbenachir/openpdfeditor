import {
  extensionOf,
  extractFiles,
  injectFiles,
  pdfCall,
  type JobError,
  type ServerTool,
} from '@ope/jobs';
import type { StoredFile } from '@ope/jobs/server';
import {
  compressPdf,
  countPages,
  imagesToPdf,
  mergePdfs,
  organizePdf,
  PdfOpsError,
  pdfToJpg,
  protectPdf,
  splitPdf,
  unlockPdf,
} from '@ope/pdf-ops';
import { ConvertError, officeToPdf } from './soffice.js';

export type ToolOutput = { name: string; bytes: Uint8Array; type: string };
export type ToolRun = { outputs: ToolOutput[]; result?: unknown };
export type ToolEnv = { maxPages: number; convertTimeoutMs: number };

/** A failure that the same input will always hit: not worth a retry. */
export class JobFailure extends Error {
  constructor(readonly code: JobError) {
    super(code);
    this.name = 'JobFailure';
  }
}

/** pdf-ops messages, as the web app's tools worker reads them. */
export function pdfOpsCode(message: string): JobError | null {
  if (/password protected/i.test(message)) return 'needs-password';
  if (/wrong password/i.test(message)) return 'wrong-password';
  if (/not a pdf/i.test(message)) return 'not-pdf';
  if (/cannot be read/i.test(message)) return 'bad-image';
  return null;
}

const baseName = (name: string) => name.replace(/\.[^./\\]+$/, '') || 'document';

/** The functions the web app's tools worker offers, run with the same @ope/pdf-ops code. */
const HANDLERS: Record<string, (...args: never[]) => unknown> = {
  merge: mergePdfs,
  split: splitPdf,
  organize: organizePdf,
  compress: compressPdf,
  protect: protectPdf,
  unlock: unlockPdf,
  pdfToJpg,
  imagesToPdf,
};

function typeOf(bytes: Uint8Array): { type: string; ext: string } {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)
    return { type: 'application/pdf', ext: 'pdf' };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { type: 'image/jpeg', ext: 'jpg' };
  return { type: 'application/octet-stream', ext: 'bin' };
}

function checkPages(bytes: Uint8Array, maxPages: number, password?: string) {
  let pages: number;
  try {
    pages = countPages(bytes, password);
  } catch {
    return; // locked or not a PDF: the tool itself says why
  }
  if (pages > maxPages) throw new JobFailure('too-many-pages');
}

async function wordToPdf(inputs: Uint8Array[], meta: StoredFile[], env: ToolEnv): Promise<ToolRun> {
  const [bytes] = inputs;
  const [file] = meta;
  let pdf: Uint8Array;
  try {
    pdf = await officeToPdf(bytes!, extensionOf(file!.name), env.convertTimeoutMs);
  } catch (e) {
    // A timeout may be a busy machine: retried once. A document LibreOffice cannot read is not.
    if (e instanceof ConvertError && e.code === 'convert-failed') {
      console.error(e.message);
      throw new JobFailure('convert-failed');
    }
    throw e;
  }
  checkPages(pdf, env.maxPages);
  return {
    outputs: [{ name: `${baseName(file!.name)}.pdf`, bytes: pdf, type: 'application/pdf' }],
  };
}

function pdfTool(options: unknown, inputs: Uint8Array[], env: ToolEnv): ToolRun {
  const call = pdfCall.parse(options);
  for (const bytes of inputs) if (typeOf(bytes).ext === 'pdf') checkPages(bytes, env.maxPages);
  const args = injectFiles(call.args, inputs) as never[];
  let result: unknown;
  try {
    result = HANDLERS[call.fn]!(...args);
  } catch (e) {
    const code = pdfOpsCode((e as Error).message);
    if (code) throw new JobFailure(code);
    // Anything else pdf-ops refuses (a page range outside the file…) fails the same way again.
    if (e instanceof PdfOpsError) throw new JobFailure('failed');
    throw e;
  }
  const { value, files } = extractFiles(result);
  return {
    result: value,
    outputs: files.map((bytes, i) => {
      const { type, ext } = typeOf(bytes);
      return { name: `output-${i + 1}.${ext}`, bytes, type };
    }),
  };
}

export async function runTool(
  tool: ServerTool,
  options: unknown,
  inputs: Uint8Array[],
  meta: StoredFile[],
  env: ToolEnv,
): Promise<ToolRun> {
  switch (tool) {
    case 'word-to-pdf':
      return wordToPdf(inputs, meta, env);
    case 'pdf-tool':
      return pdfTool(options, inputs, env);
  }
}
