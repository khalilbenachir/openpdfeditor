'use client';

/**
 * The real family of a PDF font. A PDF holds only the letters it used, so new letters
 * need the full font. Free families (Poppins, Roboto, Open Sans…) load by name from
 * Fontsource; others (Calibri…) can be uploaded by the user. Text then uses: the
 * file's own font, then this real family, then a look-alike, both on screen and in
 * the downloaded PDF.
 */
import { coverage } from '@ope/pdf-ops/sfnt';
import type { RealFonts } from './model';

type Real = { family: string; bytes: Uint8Array; covered: Set<number>; source: 'web' | 'upload' };
type FontRef = { name: string; bold: boolean; italic: boolean };

const real = new Map<string, Real>();
const tried = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
export function subscribeRealFonts(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export const realFontsVersion = () => version;

/** Font bytes for the PDF, by PDF font name. */
export const realFontBytes: RealFonts = (name) => real.get(name)?.bytes;
export const realFontSource = (name: string) => real.get(name)?.source;
export const realFamilyCss = (name: string) => real.get(name)?.family;

/** True when the real family can draw every letter of `text`. */
export function realCovers(name: string, text: string): boolean {
  const r = real.get(name);
  if (!r) return false;
  for (const ch of text) if (!/\s/u.test(ch) && !r.covered.has(ch.codePointAt(0)!)) return false;
  return true;
}

const STYLES: [RegExp, number][] = [
  [/thin|hairline/i, 100],
  [/extra ?light|ultra ?light/i, 200],
  [/light/i, 300],
  [/semi ?bol|demi ?bol/i, 600],
  [/extra ?bol|ultra ?bol|heavy/i, 800],
  [/black/i, 900],
  [/medium/i, 500],
  [/bol/i, 700],
];

/** Families that are not on Fontsource: no request for them. */
const NOT_FREE =
  /^(calibri|cambria|candara|consolas|constantia|corbel|arial|helvetica|times|courier|symbol|zapf|georgia|verdana|tahoma|trebuchet|segoe|garamond|bookantiqua|century|gill|futura|avenir|myriad|minion|frutiger|univers|optima|palatino|lucida|franklin|wingdings|sfpro|sfui|\.sf)/;

/** "ABCDEF+OpenSans-SemiBoldItalic" → { id: "open-sans", weight: 600 } */
export function webFontId(font: FontRef): { id: string; weight: number } | null {
  const bare = font.name.replace(/^[A-Z]{6}\+/, '');
  const [family = '', style = ''] = bare.split(/[-,]/);
  const id = family
    .replace(/(MT|PS|Std|Pro)$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
  if (id.length < 3 || NOT_FREE.test(id.replace(/-/g, ''))) return null;
  const weight = STYLES.find(([re]) => re.test(style))?.[1] ?? (font.bold ? 700 : 400);
  return { id, weight };
}

const closest = (wanted: number, have: number[]) =>
  have.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a), have[0] ?? 400);

async function register(font: FontRef, bytes: Uint8Array, source: Real['source']) {
  const family = `ope-real-${real.size}-${font.name.replace(/[^\w-]/g, '')}`;
  const face = new FontFace(family, new Uint8Array(bytes), {
    weight: font.bold ? '700' : '400',
    style: font.italic ? 'italic' : 'normal',
  });
  await face.load();
  document.fonts.add(face);
  real.set(font.name, { family, bytes, covered: coverage(bytes) ?? new Set(), source });
  changed();
}

/** Load the real family of a PDF font by name, once. Fails quietly: the look-alike stays. */
export function loadWebFont(font: FontRef): Promise<void> {
  let p = tried.get(font.name);
  if (!p) {
    const ref = webFontId(font);
    p = !ref
      ? Promise.resolve()
      : (async () => {
          const meta = await fetch(`https://api.fontsource.org/v1/fonts/${ref.id}`);
          if (!meta.ok) return;
          const info = (await meta.json()) as { weights?: number[]; styles?: string[] };
          if (!info.weights?.length) return;
          const weight = closest(ref.weight, info.weights);
          const style = font.italic && info.styles?.includes('italic') ? 'italic' : 'normal';
          const res = await fetch(
            `https://cdn.jsdelivr.net/fontsource/fonts/${ref.id}@latest/latin-${weight}-${style}.ttf`,
          );
          if (!res.ok || real.get(font.name)?.source === 'upload') return;
          await register(font, new Uint8Array(await res.arrayBuffer()), 'web');
        })().catch(() => undefined);
    tried.set(font.name, p);
  }
  return p;
}

/** Use a font file the user gave for a PDF font. False when the file is not a usable font. */
export async function setUploadedFont(font: FontRef, bytes: Uint8Array): Promise<boolean> {
  if (!coverage(bytes)?.size) return false;
  try {
    await register(font, bytes, 'upload');
    return true;
  } catch {
    return false;
  }
}
