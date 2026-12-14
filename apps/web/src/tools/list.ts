/** Every tool page, in the order the home page lists them. Safe in server components. */
export const TOOL_PAGES = [
  { id: 'edit', slug: 'edit-pdf', ns: 'editPdf' },
  { id: 'merge', slug: 'merge-pdf', ns: 'tools.merge' },
  { id: 'split', slug: 'split-pdf', ns: 'tools.split' },
  { id: 'organize', slug: 'organize-pdf', ns: 'tools.organize' },
  { id: 'compress', slug: 'compress-pdf', ns: 'tools.compress' },
  { id: 'sign', slug: 'sign-pdf', ns: 'signPdf' },
  { id: 'pdfToJpg', slug: 'pdf-to-jpg', ns: 'tools.pdfToJpg' },
  { id: 'jpgToPdf', slug: 'jpg-to-pdf', ns: 'tools.jpgToPdf' },
  { id: 'protect', slug: 'protect-pdf', ns: 'tools.protect' },
  { id: 'unlock', slug: 'unlock-pdf', ns: 'tools.unlock' },
  { id: 'wordToPdf', slug: 'word-to-pdf', ns: 'tools.wordToPdf' },
] as const;
