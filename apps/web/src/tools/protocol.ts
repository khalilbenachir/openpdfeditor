import type {
  CompressLevel,
  CompressResult,
  ImagesToPdfOptions,
  JpgOut,
  OrganizePage,
  PdfInput,
  PdfToJpgOptions,
  SplitOptions,
  SplitPart,
} from '@ope/pdf-ops';

export type FileInfo =
  | { status: 'ok'; pages: number; sizes: [number, number][]; encrypted: boolean }
  | { status: 'needs-password' }
  | { status: 'wrong-password' }
  | { status: 'not-pdf' };

export type Thumbnail = { png: Uint8Array; width: number; height: number };

/** Every function the tools worker offers. */
export type ToolHandlers = {
  info(bytes: Uint8Array, password?: string): FileInfo;
  /** Keep a file open in the worker for thumbnails. */
  load(key: string, bytes: Uint8Array, password?: string): void;
  thumbnail(key: string, page: number, maxSide: number): Thumbnail | null;
  forget(key: string): void;
  merge(inputs: PdfInput[]): Uint8Array;
  split(bytes: Uint8Array, options: SplitOptions, password?: string): SplitPart[];
  organize(bytes: Uint8Array, pages: OrganizePage[], password?: string): Uint8Array;
  compress(bytes: Uint8Array, level: CompressLevel, password?: string): CompressResult;
  protect(bytes: Uint8Array, password: string, current?: string): Uint8Array;
  unlock(bytes: Uint8Array, password?: string): Uint8Array;
  pdfToJpg(bytes: Uint8Array, options: PdfToJpgOptions, password?: string): JpgOut[];
  imagesToPdf(images: Uint8Array[], options: ImagesToPdfOptions): Uint8Array;
};

export type ToolName = keyof ToolHandlers;

export type ToolCall = { id: number; fn: ToolName; args: unknown[] };
export type ToolReply =
  { id: number; ok: true; result: unknown } | { id: number; ok: false; message: string };
