/// <reference lib="webworker" />
/**
 * The PDF engine runs here, off the main thread, so scrolling never waits for
 * MuPDF. Requests are queued; the page asks for renders of visible pages only
 * and cancels the ones that scrolled away before they started.
 */
import { apply, fetchFontLoader } from '@ope/pdf-ops';
import { ViewDocument } from '@ope/pdf-ops/view';
import type { WorkerRequest, WorkerResponse } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

let doc: ViewDocument | undefined;
/** The file as opened, kept for apply(): the viewer never changes it. */
let original: Uint8Array | undefined;
const loadFont = fetchFontLoader(new URL('/fonts/', self.location.origin).href);
const queue: WorkerRequest[] = [];
const cancelled = new Set<number>();
let running = false;

function reply(msg: WorkerResponse, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer);
}

async function handle(req: WorkerRequest) {
  switch (req.type) {
    case 'open': {
      doc?.close();
      doc = undefined;
      original = new Uint8Array(req.bytes);
      const { result, doc: opened } = ViewDocument.open(original, req.password);
      doc = opened;
      reply({ id: req.id, type: 'open', result });
      break;
    }
    case 'render': {
      if (!doc) throw new Error('No document open');
      const { width, height, pixels } = doc.render(req.page, req.scale, req.hideImages);
      reply({ id: req.id, type: 'render', width, height, pixels }, [pixels.buffer as ArrayBuffer]);
      break;
    }
    case 'images': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'images', images: doc.images(req.page) });
      break;
    }
    case 'imagePng': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'imagePng', png: doc.imagePng(req.page, req.image) });
      break;
    }
    case 'fields': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'fields', fields: doc.fields(req.page) });
      break;
    }
    case 'text': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'text', lines: doc.text(req.page) });
      break;
    }
    case 'highlight': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'highlight', quads: doc.highlight(req.page, req.from, req.to) });
      break;
    }
    case 'blocks': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'blocks', text: doc.blocks(req.page) });
      break;
    }
    case 'fontFile': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'fontFile', font: doc.fontFile(req.page, req.name) });
      break;
    }
    case 'needsFallback': {
      if (!doc) throw new Error('No document open');
      reply({
        id: req.id,
        type: 'needsFallback',
        value: doc.needsFallback(req.page, req.quads as never, req.text, req.fontName),
      });
      break;
    }
    case 'apply': {
      if (!original) throw new Error('No document open');
      const { pdf, reports } = await apply(original, req.ops, {
        assets: req.assets,
        loadFont,
        password: req.password,
      });
      reply({ id: req.id, type: 'apply', pdf, reports }, [pdf.buffer as ArrayBuffer]);
      break;
    }
    case 'close': {
      doc?.close();
      doc = undefined;
      reply({ id: req.id, type: 'close' });
      break;
    }
    case 'cancel':
      break;
  }
}

function pump() {
  if (running) return;
  running = true;
  // One request per task, so cancel messages can arrive between renders.
  setTimeout(async () => {
    const req = queue.shift();
    if (!req) return;
    if (cancelled.delete(req.id)) {
      reply({ id: req.id, type: 'cancelled' });
    } else {
      try {
        await handle(req);
      } catch (e) {
        reply({ id: req.id, type: 'error', message: (e as Error).message });
      }
    }
    running = false;
    if (queue.length) pump();
  }, 0);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type === 'cancel') {
    cancelled.add(req.target);
    return;
  }
  // Opening a file or closing drops all pending work for the old file.
  if (req.type === 'open' || req.type === 'close') {
    for (const old of queue.splice(0)) reply({ id: old.id, type: 'cancelled' });
  }
  queue.push(req);
  pump();
};

reply({ id: 0, type: 'ready' });
