/**
 * Fallback fonts. Most PDFs embed only the letters they use, so new text
 * usually needs a font of our own. Liberation fonts have the same widths as
 * Arial, Times New Roman and Courier New, so replaced text keeps its length.
 * Carlito and Caladea match Calibri and Cambria the same way.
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
  'Caveat.ttf',
  'Carlito-Regular.ttf',
  'Carlito-Bold.ttf',
  'Carlito-Italic.ttf',
  'Carlito-BoldItalic.ttf',
  'Caladea-Regular.ttf',
  'Caladea-Bold.ttf',
  'Caladea-Italic.ttf',
  'Caladea-BoldItalic.ttf',
] as const;
export type FontFile = (typeof FONT_FILES)[number];

export type Classification = 'sans' | 'serif' | 'mono' | 'handwriting';

const SERIF =
  /times|serif|roman|georgia|cambria|garamond|minion|palatino|book ?antiqua|baskerville|cmr|nimbusrom|tinos|caslon|didot|bodoni/;
const MONO = /courier|mono|consol|menlo|cmtt|cousine|inconsolata|code/;

/** Map a family name ("Calibri", "Times-Bold", "serif") to sans, serif or mono. */
export function classifyFamily(family: string): Classification {
  const f = family.toLowerCase().replace(/^[a-z]{6}\+/, '');
  if (/handwriting|caveat|script|hand/.test(f)) return 'handwriting';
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
  if (kind === 'handwriting') return 'Caveat.ttf';
  const italic = spec.italic || hints.italic === true;
  // Look-alikes with the same letter widths: Carlito for Calibri, Caladea for Cambria,
  // Liberation for Arial/Helvetica, Times and Courier.
  const name = spec.family.toLowerCase();
  const base = /calibri|carlito/.test(name)
    ? 'Carlito'
    : /cambria|caladea/.test(name)
      ? 'Caladea'
      : { sans: 'LiberationSans', serif: 'LiberationSerif', mono: 'LiberationMono' }[
          kind as 'sans' | 'serif' | 'mono'
        ];
  const style = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';
  return `${base}-${style}.ttf` as FontFile;
}

export function isFontFile(name: string): name is FontFile {
  return (FONT_FILES as readonly string[]).includes(name);
}

/** Loads fonts over HTTP from `baseUrl` (the web app serves them at /fonts/). */
export function fetchFontLoader(baseUrl: string): FontLoader {
  return async (file) => {
    if (!isFontFile(file)) throw new Error(`Unknown font file ${file}`);
    const res = await fetch(new URL(file, baseUrl));
    if (!res.ok) throw new Error(`Could not load font ${file} (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  };
}
