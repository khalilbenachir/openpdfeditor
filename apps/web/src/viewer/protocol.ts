import type { OpInput, OpReport } from '@ope/pdf-ops';
import type { FontFile, OpenResult, PageText, ViewLine } from '@ope/pdf-ops/view';

export type WorkerRequest =
  | { id: number; type: 'open'; bytes: ArrayBuffer; password?: string }
  | { id: number; type: 'render'; page: number; scale: number }
  | { id: number; type: 'text'; page: number }
  | { id: number; type: 'highlight'; page: number; from: [number, number]; to: [number, number] }
  | { id: number; type: 'blocks'; page: number }
  | { id: number; type: 'fontFile'; page: number; name: string }
  | {
      id: number;
      type: 'needsFallback';
      page: number;
      quads: number[][];
      text: string;
      fontName?: string;
    }
  | {
      id: number;
      type: 'apply';
      ops: OpInput[];
      assets: Record<string, Uint8Array>;
      password?: string;
    }
  | { id: number; type: 'close' }
  | { id: number; type: 'cancel'; target: number };

export type WorkerResponse =
  | { id: number; type: 'ready' }
  | { id: number; type: 'open'; result: OpenResult }
  | { id: number; type: 'render'; width: number; height: number; pixels: Uint8ClampedArray }
  | { id: number; type: 'text'; lines: ViewLine[] }
  | { id: number; type: 'highlight'; quads: number[][] }
  | { id: number; type: 'blocks'; text: PageText }
  | { id: number; type: 'fontFile'; font: FontFile | null }
  | { id: number; type: 'needsFallback'; value: boolean }
  | { id: number; type: 'apply'; pdf: Uint8Array; reports: OpReport[] }
  | { id: number; type: 'close' }
  | { id: number; type: 'cancelled' }
  | { id: number; type: 'error'; message: string };

export type { FontFile, OpenResult, PageText, ViewLine };
