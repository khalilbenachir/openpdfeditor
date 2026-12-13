/// <reference lib="webworker" />
/**
 * The PDF engine runs here, off the main thread, so scrolling never waits for
 * MuPDF. Requests are queued; the page asks for renders of visible pages only
 * and cancels the ones that scrolled away before they started.
 */
import { ViewDocument } from '@ope/pdf-ops/view';
import type { WorkerRequest, WorkerResponse } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

let doc: ViewDocument | undefined;
const queue: WorkerRequest[] = [];
const cancelled = new Set<number>();
let running = false;

function reply(msg: WorkerResponse, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer);
}

function handle(req: WorkerRequest) {
  switch (req.type) {
    case 'open': {
      doc?.close();
      doc = undefined;
      const { result, doc: opened } = ViewDocument.open(new Uint8Array(req.bytes), req.password);
      doc = opened;
      reply({ id: req.id, type: 'open', result });
      break;
    }
    case 'render': {
      if (!doc) throw new Error('No document open');
      const { width, height, pixels } = doc.render(req.page, req.scale);
      reply({ id: req.id, type: 'render', width, height, pixels }, [pixels.buffer as ArrayBuffer]);
      break;
    }
    case 'text': {
      if (!doc) throw new Error('No document open');
      reply({ id: req.id, type: 'text', lines: doc.text(req.page) });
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
  setTimeout(() => {
    running = false;
    const req = queue.shift();
    if (!req) return;
    if (cancelled.delete(req.id)) {
      reply({ id: req.id, type: 'cancelled' });
    } else {
      try {
        handle(req);
      } catch (e) {
        reply({ id: req.id, type: 'error', message: (e as Error).message });
      }
    }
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
