/// <reference lib="webworker" />
/**
 * The page tools run here, off the main thread, with the same @ope/pdf-ops
 * code the server workers will use. Files never leave the device.
 */
import * as mupdf from 'mupdf';
import {
  compressPdf,
  imagesToPdf,
  mergePdfs,
  organizePdf,
  pdfToJpg,
  protectPdf,
  splitPdf,
  unlockPdf,
} from '@ope/pdf-ops';
import type { ToolCall, ToolHandlers, ToolReply } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

/** Files opened for thumbnails, by key (a few at most). */
const open = new Map<string, mupdf.Document>();

const handlers: ToolHandlers = {
  info(bytes, password) {
    let doc: mupdf.Document;
    try {
      doc = mupdf.Document.openDocument(bytes, 'application/pdf');
      if (!doc.asPDF()) return { status: 'not-pdf' };
    } catch {
      return { status: 'not-pdf' };
    }
    try {
      if (doc.needsPassword()) {
        if (!password) return { status: 'needs-password' };
        if (!doc.authenticatePassword(password)) return { status: 'wrong-password' };
      }
      const pdf = doc.asPDF()!;
      const encrypted = !pdf.getTrailer().get('Encrypt').isNull();
      const sizes: [number, number][] = [];
      for (let i = 0; i < doc.countPages(); i++) {
        const [x0, y0, x1, y1] = doc.loadPage(i).getBounds();
        sizes.push([x1 - x0, y1 - y0]);
      }
      return { status: 'ok', pages: doc.countPages(), sizes, encrypted };
    } finally {
      doc.destroy();
    }
  },
  load(key, bytes, password) {
    open.get(key)?.destroy();
    const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
    if (doc.needsPassword() && password) doc.authenticatePassword(password);
    open.set(key, doc);
    if (open.size > 12) {
      const [oldest] = open.keys();
      open.get(oldest!)?.destroy();
      open.delete(oldest!);
    }
  },
  thumbnail(key, page, maxSide) {
    const doc = open.get(key);
    if (!doc || page >= doc.countPages()) return null;
    const p = doc.loadPage(page);
    const [x0, y0, x1, y1] = p.getBounds();
    const scale = maxSide / Math.max(x1 - x0, y1 - y0);
    const pix = p.toPixmap(
      mupdf.Matrix.scale(scale, scale),
      mupdf.ColorSpace.DeviceRGB,
      false,
      true,
    );
    return { png: pix.asPNG().slice(), width: pix.getWidth(), height: pix.getHeight() };
  },
  forget(key) {
    open.get(key)?.destroy();
    open.delete(key);
  },
  merge: (inputs) => mergePdfs(inputs),
  split: (bytes, options, password) => splitPdf(bytes, options, password),
  organize: (bytes, pages, password) => organizePdf(bytes, pages, password),
  compress: (bytes, level, password) => compressPdf(bytes, level, password),
  protect: (bytes, password, current) => protectPdf(bytes, password, current),
  unlock: (bytes, password) => unlockPdf(bytes, password),
  pdfToJpg: (bytes, options, password) => pdfToJpg(bytes, options, password),
  imagesToPdf: (images, options) => imagesToPdf(images, options),
};

/** Byte arrays in the result, to hand them over instead of copying. */
function buffers(value: unknown, out: Transferable[] = []): Transferable[] {
  if (value instanceof Uint8Array) out.push(value.buffer as ArrayBuffer);
  else if (Array.isArray(value)) for (const v of value) buffers(v, out);
  else if (value && typeof value === 'object')
    for (const v of Object.values(value)) buffers(v, out);
  return out;
}

self.onmessage = (event: MessageEvent<ToolCall>) => {
  const { id, fn, args } = event.data;
  let reply: ToolReply;
  try {
    const result = (handlers[fn] as (...a: unknown[]) => unknown)(...args);
    reply = { id, ok: true, result };
    self.postMessage(reply, buffers(result));
  } catch (e) {
    reply = { id, ok: false, message: (e as Error).message };
    self.postMessage(reply);
  }
};

self.postMessage({ id: 0, ok: true, result: 'ready' } satisfies ToolReply);
