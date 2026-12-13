/**
 * Fallback fonts. Most PDFs embed only the letters they use, so new text
 * usually needs a font of our own. Liberation fonts have the same widths as
 * Arial, Times New Roman and Courier New, so replaced text keeps its length.
 * Arabic uses Noto Naskh Arabic. Files live in packages/pdf-ops/fonts/.
 */
import type { FontSpec } from './schema';

/** Loads a font file by name: from disk in Node, over HTTP in the browser. */
export type FontLoader = (file: string) => Promise<Uint8Array>;

export const FONT_FILES = [
  'LiberationSans-Regular.ttf',
  'LiberationSans-Bold.ttf',
  'LiberationSans-Italic.ttf',
  'LiberationSans-BoldItalic.ttf',
  'LiberationSerif-Regular.ttf',
  'LiberationSerif-Bold.ttf',
  'LiberationSerif-Italic.ttf',
  'LiberationSerif-BoldItalic.ttf',
  'LiberationMono-Regular.ttf',
  'LiberationMono-Bold.ttf',
  'LiberationMono-Italic.ttf',
  'LiberationMono-BoldItalic.ttf',
  'NotoNaskhArabic-Regular.ttf',
  'NotoNaskhArabic-Bold.ttf',
] as const;
export type FontFile = (typeof FONT_FILES)[number];

export type Classification = 'sans' | 'serif' | 'mono';

const SERIF =
  /times|serif|roman|georgia|cambria|garamond|minion|palatino|book ?antiqua|baskerville|cmr|nimbusrom|tinos|caslon|didot|bodoni/;
const MONO = /courier|mono|consol|menlo|cmtt|cousine|inconsolata|code/;

/** Map a family name ("Calibri", "Times-Bold", "serif") to sans, serif or mono. */
export function classifyFamily(family: string): Classification {
  const f = family.toLowerCase().replace(/^[a-z]{6}\+/, '');
  if (MONO.test(f)) return 'mono';
  if (SERIF.test(f) && !/sans/.test(f)) return 'serif';
  return 'sans';
}

export type FallbackHints = { serif?: boolean; mono?: boolean; bold?: boolean; italic?: boolean };

/** Pick the fallback font file for a font spec and a script. */
export function pickFallbackFont(
  spec: Pick<FontSpec, 'family' | 'weight' | 'italic'>,
  script: 'arabic' | 'latin',
  hints: FallbackHints = {},
): FontFile {
  const bold = spec.weight >= 600 || hints.bold === true;
  if (script === 'arabic') return bold ? 'NotoNaskhArabic-Bold.ttf' : 'NotoNaskhArabic-Regular.ttf';
  let kind = classifyFamily(spec.family);
  if (hints.mono) kind = 'mono';
  else if (hints.serif && kind === 'sans' && !/sans/i.test(spec.family)) kind = 'serif';
  const italic = spec.italic || hints.italic === true;
  const base = { sans: 'LiberationSans', serif: 'LiberationSerif', mono: 'LiberationMono' }[kind];
  const style = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';
  return `${base}-${style}.ttf` as FontFile;
}

export function isFontFile(name: string): name is FontFile {
  return (FONT_FILES as readonly string[]).includes(name);
}
