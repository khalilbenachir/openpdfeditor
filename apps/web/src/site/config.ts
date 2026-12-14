/** Public address of the site. Set NEXT_PUBLIC_SITE_URL in production (no trailing slash). */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://openpdfeditor.com').replace(
  /\/$/,
  '',
);

export const SITE_NAME = 'OpenPDFEditor';

/** The AGPL source code. */
export const SOURCE_URL = 'https://github.com/khalilbenachir/openpdfeditor';
