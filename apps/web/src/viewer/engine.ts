/**
 * Main-thread side of the PDF worker: promise-based calls with cancellation.
 * One engine per editor page; the worker (and its WASM) loads only when a
 * tool page mounts, never on the landing pages.
 */
import type { OpInput, OpReport } from '@ope/pdf-ops';
import type {
  FieldView,
  FontFile,
  OpenResult,
  PageImage,
  PageText,
  ViewLine,
  WorkerRequest,
  WorkerResponse,
} from './protocol';

export class Cancelled extends Error {
  constructor() {
    super('cancelled');
    this.name = 'Cancelled';
  }
}

type Pending = { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void };
type Distribute<T> = T extends unknown ? Omit<T, 'id'> : never;

export class PdfEngine {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  readonly ready: Promise<void>;

  constructor() {
    this.worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
    let markReady!: () => void;
    this.ready = new Promise((r) => (markReady = r));
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === 'ready') return markReady();
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.type === 'cancelled') p.reject(new Cancelled());
      else if (msg.type === 'error') p.reject(new Error(msg.message));
      else p.resolve(msg);
    };
  }

  private call(req: Distribute<WorkerRequest>, transfer: Transferable[] = []) {
    const id = this.nextId++;
    const promise = new Promise<WorkerResponse>((resolve, reject) =>
      this.pending.set(id, { resolve, reject }),
    );
    this.worker.postMessage({ ...req, id }, transfer);
    return { id, promise };
  }

  async open(bytes: ArrayBuffer, password?: string): Promise<OpenResult> {
    // The worker keeps its own copy; the caller keeps the original for download later.
    const copy = bytes.slice(0);
    const res = await this.call({ type: 'open', bytes: copy, password }, [copy]).promise;
    if (res.type !== 'open') throw new Error('unexpected reply');
    return res.result;
  }

  /** Render a page. `signal` cancels it if it has not started yet. */
  async render(
    page: number,
    scale: number,
    signal?: AbortSignal,
    hideImages?: number[],
  ): Promise<ImageData> {
    const { id, promise } = this.call({ type: 'render', page, scale, hideImages });
    const onAbort = () =>
      this.worker.postMessage({ id: 0, type: 'cancel', target: id } satisfies WorkerRequest);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await promise;
      if (res.type !== 'render') throw new Error('unexpected reply');
      return new ImageData(res.pixels as Uint8ClampedArray<ArrayBuffer>, res.width, res.height);
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** Images the page content draws (box, rotation, pixel size). */
  async images(page: number): Promise<PageImage[]> {
    const res = await this.call({ type: 'images', page }).promise;
    if (res.type !== 'images') throw new Error('unexpected reply');
    return res.images;
  }

  /** One image of a page as PNG, to show it while it is moved. */
  async imagePng(page: number, image: number): Promise<Uint8Array | null> {
    const res = await this.call({ type: 'imagePng', page, image }).promise;
    if (res.type !== 'imagePng') throw new Error('unexpected reply');
    return res.png;
  }

  /** Form fields of a page. */
  async fields(page: number): Promise<FieldView[]> {
    const res = await this.call({ type: 'fields', page }).promise;
    if (res.type !== 'fields') throw new Error('unexpected reply');
    return res.fields;
  }

  async text(page: number): Promise<ViewLine[]> {
    const res = await this.call({ type: 'text', page }).promise;
    if (res.type !== 'text') throw new Error('unexpected reply');
    return res.lines;
  }

  /** Quads of the existing text between two points on a page (for highlight, underline, strike-out). */
  async highlight(page: number, from: [number, number], to: [number, number]): Promise<number[][]> {
    const res = await this.call({ type: 'highlight', page, from, to }).promise;
    if (res.type !== 'highlight') throw new Error('unexpected reply');
    return res.quads;
  }

  /** Editable text blocks of a page, and whether the page is a scan. */
  async blocks(page: number): Promise<PageText> {
    const res = await this.call({ type: 'blocks', page }).promise;
    if (res.type !== 'blocks') throw new Error('unexpected reply');
    return res.text;
  }

  /** The embedded font file called `name` on a page, when a browser can load it. */
  async fontFile(page: number, name: string): Promise<FontFile | null> {
    const res = await this.call({ type: 'fontFile', page, name }).promise;
    if (res.type !== 'fontFile') throw new Error('unexpected reply');
    return res.font;
  }

  /** True when the original font of the text under `quads` cannot draw `text`. */
  async needsFallback(
    page: number,
    quads: number[][],
    text: string,
    fontName?: string,
  ): Promise<boolean> {
    const res = await this.call({ type: 'needsFallback', page, quads, text, fontName }).promise;
    if (res.type !== 'needsFallback') throw new Error('unexpected reply');
    return res.value;
  }

  /** Apply edits to the open file and return the new PDF. */
  async apply(
    ops: OpInput[],
    assets: Record<string, Uint8Array>,
    password?: string,
  ): Promise<{ pdf: Uint8Array; reports: OpReport[] }> {
    const res = await this.call({ type: 'apply', ops, assets, password }).promise;
    if (res.type !== 'apply') throw new Error('unexpected reply');
    return { pdf: res.pdf, reports: res.reports };
  }

  destroy() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Cancelled());
    this.pending.clear();
  }
}
