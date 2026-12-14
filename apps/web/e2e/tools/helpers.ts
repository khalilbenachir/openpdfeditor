/**
 * Helpers for the page tools (Merge, Split, Organize…): open a tool, add files,
 * run it, and read back what the Download button gives (a PDF, a JPG or a ZIP).
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import * as mupdf from 'mupdf';
import { corpusPath, inspectPdf } from '../helpers/pdf';

export { corpusPath, inspectPdf };

export type FileArg = string | { name: string; mimeType: string; buffer: Buffer };

/** Open a tool page and wait until its engine has started. */
export async function openTool(page: Page, slug: string, choose: string) {
  await page.goto(`/en/${slug}`);
  await expect(page.getByRole('button', { name: choose })).toBeEnabled({ timeout: 15_000 });
}

/** Pick files: corpus paths like "public/x.pdf", absolute paths, or buffers. */
export async function addFiles(page: Page, files: FileArg[]) {
  await page.getByTestId('file-input').setInputFiles(
    files.map((f) => {
      if (typeof f !== 'string') return f;
      const path = f.startsWith('/') ? f : corpusPath(f);
      const mimeType = /\.pdf$/i.test(path)
        ? 'application/pdf'
        : /\.png$/i.test(path)
          ? 'image/png'
          : 'application/octet-stream';
      return { name: basename(path), mimeType, buffer: readFileSync(path) };
    }),
  );
}

/** Click the tool's main button, wait for the result, click Download and return the file. */
export async function runAndDownload(page: Page, action: string) {
  // In the chromium-server project every file is "too large": check it goes to the server.
  if (await page.evaluate(() => localStorage.getItem('ope.deviceMaxBytes')))
    await expect(page.getByTestId('server-notice')).toBeVisible();
  await page.getByRole('button', { name: action, exact: true }).click();
  return downloadResult(page);
}

export async function downloadResult(page: Page) {
  const button = page.getByRole('button', { name: 'Download', exact: true });
  await expect(button).toBeVisible({ timeout: 60_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(Buffer.concat(chunks)) };
}

/** Entries of a downloaded ZIP, in order. */
export function unzip(bytes: Uint8Array): { name: string; bytes: Uint8Array }[] {
  return Object.entries(unzipSync(bytes)).map(([name, b]) => ({ name, bytes: b }));
}

/** Page numbers printed on the pages ("Page 3") — page order checks for generated files. */
export const pageTexts = (pdf: Uint8Array) => inspectPdf(pdf).pages.map((p) => p.text);

/** Pixel size of a JPG. */
export function jpgSize(bytes: Uint8Array): [number, number] {
  const img = new mupdf.Image(bytes);
  return [img.getWidth(), img.getHeight()];
}

/** A PDF with `pages` pages, each saying "Page N", made with MuPDF. */
export function numberedPdf(pages: number, name = 'numbered.pdf'): FileArg {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font('Helvetica'));
  for (let p = 1; p <= pages; p++) {
    const res = doc.addObject({ Font: { F1: font } });
    doc.insertPage(
      -1,
      doc.addPage([0, 0, 595, 842], 0, res, `BT /F1 24 Tf 72 700 Td (Page ${p}) Tj ET`),
    );
  }
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.from(doc.saveToBuffer('compress').asUint8Array()),
  };
}

/** A one-page PDF with a big noisy photo (compresses badly as it is), drawn 300 × 200 points. */
export function photoPdf(name = 'photo.pdf'): FileArg {
  const w = 2400;
  const h = 1600;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  let seed = 7;
  for (let i = 0; i < px.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    px[i] = ((((i / 3) % w) / w) * 200 + (seed % 56)) | 0;
  }
  const doc = new mupdf.PDFDocument();
  const ref = doc.addImage(new mupdf.Image(pix));
  const res = doc.addObject({ XObject: { Im0: ref } });
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, 'q 300 0 0 200 100 500 cm /Im0 Do Q'));
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.from(doc.saveToBuffer('compress').asUint8Array()),
  };
}

/** A JPG of the given size (a colour gradient), made with MuPDF. */
export function jpg(w: number, h: number, name: string): FileArg {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let i = 0; i < px.length; i += 3) {
    const x = (i / 3) % w;
    px[i] = (x / w) * 255;
    px[i + 1] = 80;
    px[i + 2] = 160;
  }
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(pix.asJPEG(85)) };
}
