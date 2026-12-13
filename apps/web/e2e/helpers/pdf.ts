/**
 * Shared helpers for the end-to-end test of every operation.
 * Each operation test: open a corpus PDF, act like a user, download,
 * then inspect the downloaded PDF itself (not just the screen).
 */
import type { Page } from '@playwright/test';

/** What a test can check about a downloaded PDF. Filled in by Phase 2 (pdf-ops). */
export type PdfReport = {
  pageCount: number;
  textByPage: string[];
};

/** Open a file from /corpus in the current tool page. TODO(Phase 3): implement with the drop zone. */
export async function uploadPdf(_page: Page, _corpusFile: string): Promise<void> {
  throw new Error('uploadPdf: not implemented yet (Phase 3, viewer)');
}

/** Click Download and return the saved PDF bytes. TODO(Phase 4): implement with the editor. */
export async function download(_page: Page): Promise<Uint8Array> {
  throw new Error('download: not implemented yet (Phase 4, editor)');
}

/** Read a PDF with @ope/pdf-ops. TODO(Phase 2): implement once pdf-ops can open files. */
export async function inspectPdf(_bytes: Uint8Array): Promise<PdfReport> {
  throw new Error('inspectPdf: not implemented yet (Phase 2, pdf-ops)');
}
