/**
 * Main-thread side of the tools worker. The worker (and MuPDF's WASM) starts
 * when a tool page mounts, never on the landing pages.
 */
import type { ToolCall, ToolHandlers, ToolName, ToolReply } from './protocol';
import type { ServerErrorCode } from './server';

/** Why a tool failed, as the page explains it. */
export type ToolErrorCode =
  'needs-password' | 'wrong-password' | 'not-pdf' | 'bad-image' | 'failed' | ServerErrorCode;

export class ToolError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ToolError';
  }
}

export function errorCode(message: string): ToolErrorCode {
  if (/password protected/i.test(message)) return 'needs-password';
  if (/wrong password/i.test(message)) return 'wrong-password';
  if (/not a pdf/i.test(message)) return 'not-pdf';
  if (/cannot be read/i.test(message)) return 'bad-image';
  return 'failed';
}

/** What a tool's run function calls: on the device (ToolsClient) or on the server (RemoteToolsClient). */
export type ToolRunner = {
  call<K extends ToolName>(
    fn: K,
    ...args: Parameters<ToolHandlers[K]>
  ): Promise<ReturnType<ToolHandlers[K]>>;
};

export class ToolsClient implements ToolRunner {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  readonly ready: Promise<void>;

  constructor() {
    this.worker = new Worker(new URL('./tools.worker.ts', import.meta.url), { type: 'module' });
    let markReady!: () => void;
    this.ready = new Promise((r) => (markReady = r));
    this.worker.onmessage = (e: MessageEvent<ToolReply>) => {
      const msg = e.data;
      if (msg.id === 0) return markReady();
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new ToolError(errorCode(msg.message), msg.message));
    };
  }

  /** Call a worker function. Byte arrays in `args` are copied, so callers keep theirs. */
  call<K extends ToolName>(
    fn: K,
    ...args: Parameters<ToolHandlers[K]>
  ): Promise<ReturnType<ToolHandlers[K]>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, fn, args } satisfies ToolCall);
    });
  }

  destroy() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new ToolError('failed', 'closed'));
    this.pending.clear();
  }
}
