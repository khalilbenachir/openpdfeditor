/** Every public page, for the site-wide checks (axe, SEO). */
export const TOOL_SLUGS = [
  'edit-pdf',
  'merge-pdf',
  'split-pdf',
  'organize-pdf',
  'compress-pdf',
  'sign-pdf',
  'pdf-to-jpg',
  'jpg-to-pdf',
  'protect-pdf',
  'unlock-pdf',
  'word-to-pdf',
];

export const PAGES = ['', ...TOOL_SLUGS.map((s) => `/${s}`), '/blog', '/privacy'];

export const LOCALES = ['en', 'fr', 'es', 'pt', 'nl', 'ar'];
