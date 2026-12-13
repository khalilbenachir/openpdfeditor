import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { inspectPdf } from './helpers/pdf';

// Checks the E2E helper itself, so operation tests can rely on it. Runs once (no browser needed).
test('inspectPdf reads a corpus file', ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'helper check, browser-independent');
  const bytes = new Uint8Array(
    readFileSync(new URL('../../../corpus/public/irs-w9-form.pdf', import.meta.url)),
  );
  const report = inspectPdf(bytes);
  expect(report.pageCount).toBe(6);
  expect(report.pages[0]!.text).toContain('Request for Taxpayer');
});
