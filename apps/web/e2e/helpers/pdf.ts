/**
 * Shared helpers for the end-to-end test of every operation.
 * Each operation test: open a corpus PDF, act like a user, download,
 * then inspect the downloaded PDF itself (not just the screen).
 */
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

import { inspectPdf as inspect, type PdfInspection } from '@ope/pdf-ops';

/** What a test can check about a downloaded PDF: page count, text, fonts, images, annotations. */
export type PdfReport = PdfInspection;

export const corpusPath = (file: string) =>
  fileURLToPath(new URL(`../../../../corpus/${file}`, import.meta.url));

/** Open a corpus file in the tool page and wait for the first page to be drawn. */
export async function openPdf(
  page: Page,
  corpusFile: string,
  chooseLabel = 'Choose a PDF',
): Promise<void> {
  // The button is enabled once the PDF engine has started.
  await expect(page.getByRole('button', { name: chooseLabel })).toBeEnabled();
  await page.getByTestId('file-input').setInputFiles(corpusPath(corpusFile));
  await expect(page.getByTestId('page-list').locator('[data-page="1"]')).toHaveAttribute(
    'data-rendered',
    'true',
    {
      timeout: 15_000,
    },
  );
}

/** @deprecated use openPdf */
export const uploadPdf = openPdf;

/** Click Download and return the saved PDF bytes and file name. */
export async function download(page: Page): Promise<Uint8Array> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return new Uint8Array(Buffer.concat(chunks));
}

/** Read a downloaded PDF with @ope/pdf-ops (the same code the editor uses). */
export function inspectPdf(bytes: Uint8Array, password?: string): PdfReport {
  return inspect(bytes, { password, imageBoxes: true });
}
