/**
 * Word to PDF through the whole server pipeline: API, storage, BullMQ queue,
 * LibreOffice worker. Needs `docker compose up` and E2E_SERVER=1.
 */
import { expect, test } from '@playwright/test';
import { addFiles, inspectPdf, openTool, runAndDownload } from '../tools/helpers';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

test.describe('word to pdf', () => {
  test.setTimeout(120_000);

  test('converts a Word report with headings, a list, a table and a page break', async ({
    page,
  }) => {
    await openTool(page, 'word-to-pdf', 'Choose a Word file');
    await expect(page.getByText(/deleted within an hour/).first()).toBeVisible();
    await addFiles(page, ['public/gen-word-report.docx']);
    await expect(page.getByTestId('file-list')).toContainText('gen-word-report.docx');
    const { name, bytes } = await runAndDownload(page, 'Convert to PDF');
    expect(name).toBe('gen-word-report.pdf');
    const info = inspectPdf(bytes);
    expect(info.pageCount).toBe(2);
    expect(info.pages[0]!.text).toContain('Quarterly report');
    expect(info.pages[0]!.text).toContain('North Africa');
    expect(info.pages[1]!.text).toContain('café, señor, coração, één');
    // Calibri is replaced by its metric twin, Carlito, and embedded.
    expect(info.pages[0]!.lines.flatMap((l) => l.fonts).join()).toMatch(/Carlito/);
  });

  test('keeps Arabic text, right to left', async ({ page }) => {
    await openTool(page, 'word-to-pdf', 'Choose a Word file');
    await addFiles(page, ['public/gen-word-arabic.docx']);
    const { bytes } = await runAndDownload(page, 'Convert to PDF');
    const text = inspectPdf(bytes).pages[0]!.text;
    // (MuPDF's extraction splits some Arabic words of LibreOffice's output; check a clean line.)
    expect(text).toContain('مرحبا بكم في خدمة تحويل المستندات');
    expect(text).toContain('OpenPDFEditor converts Word files.');
  });

  test('works when event streams are blocked (polling)', async ({ page }) => {
    await page.route('**/jobs/*/events', (route) => route.abort());
    await openTool(page, 'word-to-pdf', 'Choose a Word file');
    await addFiles(page, ['public/gen-word-report.docx']);
    const { bytes } = await runAndDownload(page, 'Convert to PDF');
    expect(inspectPdf(bytes).pageCount).toBe(2);
  });

  test('shows the stages of the job', async ({ page }) => {
    await openTool(page, 'word-to-pdf', 'Choose a Word file');
    await addFiles(page, ['public/gen-word-report.docx']);
    const seen = new Set<string>();
    const watch = setInterval(() => {
      void page
        .getByTestId('work-status')
        .textContent({ timeout: 100 })
        .then((t) => t && seen.add(t))
        .catch(() => {});
    }, 50);
    await runAndDownload(page, 'Convert to PDF');
    clearInterval(watch);
    expect([...seen].some((t) => /Uploading|Waiting|Working on it|Getting your file/.test(t))).toBe(
      true,
    );
  });

  test('refuses other files', async ({ page }) => {
    await openTool(page, 'word-to-pdf', 'Choose a Word file');
    await addFiles(page, ['public/invoice-generated.pdf']);
    await expect(
      page.getByText('invoice-generated.pdf is not a Word document (.docx, .doc, .odt or .rtf).'),
    ).toBeVisible();
  });

  test('explains a file LibreOffice cannot read', async ({ page }) => {
    await openTool(page, 'word-to-pdf', 'Choose a Word file');
    // A .doc that is really a broken ZIP: LibreOffice gives up on it.
    const broken = Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(2000, 0xff)]);
    await addFiles(page, [
      { name: 'broken.docx', mimeType: 'application/octet-stream', buffer: broken },
    ]);
    await page.getByRole('button', { name: 'Convert to PDF', exact: true }).click();
    await expect(page.getByText(/could not convert this document/)).toBeVisible({
      timeout: 90_000,
    });
  });

  test('explains the hourly limit and an unreachable server', async ({ page }) => {
    await openTool(page, 'word-to-pdf', 'Choose a Word file');
    await addFiles(page, ['public/gen-word-report.docx']);
    await page.route(`${API}/jobs`, (route) =>
      route.fulfill({ status: 429, json: { error: 'rate-limited' } }),
    );
    await page.getByRole('button', { name: 'Convert to PDF', exact: true }).click();
    await expect(page.getByText(/many files through our servers this hour/)).toBeVisible();
    await page.unroute(`${API}/jobs`);
    await page.route(`${API}/jobs`, (route) => route.abort());
    await page.getByRole('button', { name: 'Convert to PDF', exact: true }).click();
    await expect(page.getByText(/could not reach our servers/)).toBeVisible();
  });
});
