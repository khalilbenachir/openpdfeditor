import type { OpenResult, ViewLine } from '@ope/pdf-ops/view';

export type WorkerRequest =
  | { id: number; type: 'open'; bytes: ArrayBuffer; password?: string }
  | { id: number; type: 'render'; page: number; scale: number }
  | { id: number; type: 'text'; page: number }
  | { id: number; type: 'close' }
  | { id: number; type: 'cancel'; target: number };

export type WorkerResponse =
  | { id: number; type: 'ready' }
  | { id: number; type: 'open'; result: OpenResult }
  | { id: number; type: 'render'; width: number; height: number; pixels: Uint8ClampedArray }
  | { id: number; type: 'text'; lines: ViewLine[] }
  | { id: number; type: 'close' }
  | { id: number; type: 'cancelled' }
  | { id: number; type: 'error'; message: string };

export type { OpenResult, ViewLine };
