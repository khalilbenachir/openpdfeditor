/** Every tool page, in the order the home page lists them. Safe in server components. */
export const TOOL_PAGES = [
  { id: 'edit', slug: 'edit-pdf', ns: 'editPdf', onDevice: true },
  { id: 'merge', slug: 'merge-pdf', ns: 'tools.merge', onDevice: true },
  { id: 'split', slug: 'split-pdf', ns: 'tools.split', onDevice: true },
  { id: 'organize', slug: 'organize-pdf', ns: 'tools.organize', onDevice: true },
  { id: 'compress', slug: 'compress-pdf', ns: 'tools.compress', onDevice: true },
  { id: 'sign', slug: 'sign-pdf', ns: 'signPdf', onDevice: true },
  { id: 'pdfToJpg', slug: 'pdf-to-jpg', ns: 'tools.pdfToJpg', onDevice: true },
  { id: 'jpgToPdf', slug: 'jpg-to-pdf', ns: 'tools.jpgToPdf', onDevice: true },
  { id: 'protect', slug: 'protect-pdf', ns: 'tools.protect', onDevice: true },
  { id: 'unlock', slug: 'unlock-pdf', ns: 'tools.unlock', onDevice: true },
  // Word to PDF runs LibreOffice on the server; the file is deleted within an hour.
  { id: 'wordToPdf', slug: 'word-to-pdf', ns: 'tools.wordToPdf', onDevice: false },
] as const;

export type ToolPageInfo = (typeof TOOL_PAGES)[number];
export type ToolPageId = ToolPageInfo['id'];

export function toolPage(id: ToolPageId): ToolPageInfo {
  return TOOL_PAGES.find((t) => t.id === id)!;
}

/** Tools shown under "Related tools" on each tool page. */
export const RELATED: Record<ToolPageId, readonly ToolPageId[]> = {
  edit: ['sign', 'organize', 'compress', 'merge'],
  merge: ['split', 'organize', 'compress', 'edit'],
  split: ['merge', 'organize', 'pdfToJpg', 'edit'],
  organize: ['merge', 'split', 'edit', 'compress'],
  compress: ['merge', 'split', 'pdfToJpg', 'edit'],
  sign: ['edit', 'protect', 'merge', 'compress'],
  pdfToJpg: ['jpgToPdf', 'split', 'compress', 'edit'],
  jpgToPdf: ['pdfToJpg', 'merge', 'compress', 'wordToPdf'],
  protect: ['unlock', 'sign', 'compress', 'edit'],
  unlock: ['protect', 'edit', 'merge', 'split'],
  wordToPdf: ['jpgToPdf', 'merge', 'compress', 'edit'],
};
