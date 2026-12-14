import { countPages } from '@ope/pdf-ops';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { ConvertError, officeToPdf } from './soffice.js';

const hasSoffice = (() => {
  try {
    execFileSync(process.env.SOFFICE ?? 'soffice', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasSoffice)('officeToPdf (needs LibreOffice)', () => {
  it('converts a .docx', async () => {
    const docx = new Uint8Array(
      await readFile(new URL('../../../corpus/public/gen-word-report.docx', import.meta.url)),
    );
    const pdf = await officeToPdf(docx, 'docx', 60_000);
    expect(countPages(pdf)).toBe(2);
  }, 90_000);

  it('stops after the time limit', async () => {
    const docx = new Uint8Array(
      await readFile(new URL('../../../corpus/public/gen-word-report.docx', import.meta.url)),
    );
    await expect(officeToPdf(docx, 'docx', 50)).rejects.toMatchObject({ code: 'timeout' });
  }, 30_000);

  it('says when it cannot convert', async () => {
    const broken = new Uint8Array([0x50, 0x4b, 3, 4, ...new Array(500).fill(0xff)]);
    const e = await officeToPdf(broken, 'docx', 60_000).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ConvertError);
    expect((e as ConvertError).code).toBe('convert-failed');
  }, 90_000);
});
