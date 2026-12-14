/**
 * Text layout: split into script runs, shape with HarfBuzz (Arabic joining,
 * right-to-left order, kerning), measure, wrap. Positions are in em units
 * (multiply by the font size for points), left to right in visual order.
 */
import * as hb from 'harfbuzzjs';
import type * as mupdf from 'mupdf';
import type { FontFile } from './fonts';

export const ARABIC_CHAR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const STRONG_LTR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;

export type Glyph = { gid: number; x: number; y: number };
/** Glyphs drawn with one font. `font` is a fallback file name or "embedded". */
/** `font` is "embedded", a bundled font file name, or "asset:<id>" for a font file the caller gave. */
export type Piece = { font: string; glyphs: Glyph[]; text: string };
export type LaidOutLine = { pieces: Piece[]; width: number; text: string };

export function hasArabic(text: string): boolean {
  return ARABIC_CHAR.test(text);
}

/** Paragraph direction from the first strong character. */
export function resolveDirection(text: string, dir: 'ltr' | 'rtl' | 'auto'): 'ltr' | 'rtl' {
  if (dir !== 'auto') return dir;
  for (const ch of text) {
    if (ARABIC_CHAR.test(ch)) return 'rtl';
    if (STRONG_LTR.test(ch)) return 'ltr';
  }
  return 'ltr';
}

type Run = { text: string; arabic: boolean };

/** Split into Arabic and non-Arabic runs; spaces and punctuation stay with the run before them. */
export function splitRuns(text: string): Run[] {
  const runs: Run[] = [];
  for (const ch of text) {
    const isArabic = ARABIC_CHAR.test(ch);
    const neutral = !isArabic && !STRONG_LTR.test(ch) && !/[0-9]/.test(ch);
    const last = runs[runs.length - 1];
    if (last && (neutral || last.arabic === isArabic)) last.text += ch;
    else runs.push({ text: ch, arabic: isArabic });
  }
  return runs;
}

type HbFont = { font: hb.Font; upem: number };
const hbCache = new Map<Uint8Array, HbFont>();

function hbFontFor(bytes: Uint8Array): HbFont {
  let f = hbCache.get(bytes);
  if (!f) {
    const face = new hb.Face(new hb.Blob(bytes), 0);
    f = { font: new hb.Font(face), upem: face.upem };
    hbCache.set(bytes, f);
  }
  return f;
}

/** Shape one run with HarfBuzz. Returns glyphs in visual order and the advance in em. */
export function shape(
  bytes: Uint8Array,
  text: string,
  rtl: boolean,
): { glyphs: Glyph[]; width: number } {
  const { font, upem } = hbFontFor(bytes);
  const buffer = new hb.Buffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  buffer.setDirection(rtl ? hb.Direction.RTL : hb.Direction.LTR);
  hb.shape(font, buffer);
  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  const glyphs: Glyph[] = [];
  let pen = 0;
  infos.forEach((info, i) => {
    const p = positions[i]!;
    glyphs.push({ gid: info.codepoint, x: (pen + p.xOffset) / upem, y: p.yOffset / upem });
    pen += p.xAdvance;
  });
  return { glyphs, width: pen / upem };
}

/**
 * Lay out with an embedded font, without shaping (one glyph per character).
 * Returns null when any character is missing from the font (a subset font).
 */
export function layoutEmbedded(font: mupdf.Font, text: string): LaidOutLine | null {
  if (hasArabic(text)) return null;
  const glyphs: Glyph[] = [];
  let pen = 0;
  for (const ch of text) {
    let gid: number;
    try {
      gid = font.encodeCharacter(ch);
    } catch {
      return null;
    }
    if (gid <= 0 && ch !== ' ') return null;
    if (gid <= 0) {
      // Subset fonts from browsers often have no space glyph: leave a normal word gap.
      pen += 0.278;
      continue;
    }
    const advance = font.advanceGlyph(gid);
    // Subsets can keep unused glyph slots empty, with no width: treat them as missing.
    if (advance <= 0 && !/\p{M}/u.test(ch)) return null;
    glyphs.push({ gid, x: pen, y: 0 });
    pen += advance;
  }
  return { pieces: [{ font: 'embedded', glyphs, text }], width: pen, text };
}

/** A font to draw letters the embedded font lacks; `covered` limits it to letters it really has. */
export type FallbackFont = { file: string; bytes: Uint8Array; covered?: Set<number> | null };

/**
 * Lay out with an embedded font, drawing only the letters it lacks (a subset font)
 * with the first fallback that has them (the real family when we have it, then a
 * look-alike), so the rest of the text keeps its original look.
 */
export function layoutMixed(
  font: mupdf.Font | null,
  text: string,
  fallbacks: FallbackFont[],
  covered?: Set<number>,
): LaidOutLine {
  const pieces: Piece[] = [];
  let pen = 0;
  type Run = { source: number; text: string; glyphs: Glyph[]; start: number };
  let run: Run | null = null;
  const flush = () => {
    if (!run) return;
    if (run.source < 0) {
      pieces.push({ font: 'embedded', glyphs: run.glyphs, text: run.text });
    } else {
      const f = fallbacks[run.source]!;
      const shaped = shape(f.bytes, run.text, false);
      const start = run.start;
      pieces.push({
        font: f.file,
        text: run.text,
        glyphs: shaped.glyphs.map((g) => ({ ...g, x: g.x + start })),
      });
      pen = start + shaped.width;
    }
    run = null;
  };
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    let gid = 0;
    if (font) {
      try {
        gid = font.encodeCharacter(ch);
      } catch {
        gid = 0;
      }
    }
    const advance = gid > 0 ? font!.advanceGlyph(gid) : 0;
    const embedded =
      !!font &&
      (ch === ' ' ||
        (gid > 0 && (advance > 0 || /\p{M}/u.test(ch)) && (!covered || covered.has(cp))));
    let source = -1;
    if (!embedded) {
      source = fallbacks.findIndex(
        (f, k) => k === fallbacks.length - 1 || !f.covered || f.covered.has(cp),
      );
    }
    if (!run || run.source !== source) {
      flush();
      run = { source, text: '', glyphs: [], start: pen };
    }
    run.text += ch;
    if (source < 0) {
      if (gid > 0) run.glyphs.push({ gid, x: pen, y: 0 });
      // Subset fonts from browsers often have no space glyph: leave a normal word gap.
      pen += gid > 0 ? advance : 0.278;
    }
  }
  flush();
  return { pieces, width: pen, text };
}

/** Lay out one line with fallback fonts: Latin font for Latin runs, Arabic font for Arabic runs. */
export function layoutFallback(
  text: string,
  dir: 'ltr' | 'rtl',
  latin: { file: FontFile; bytes: Uint8Array },
  arabic: { file: FontFile; bytes: Uint8Array },
): LaidOutLine {
  const runs = splitRuns(text);
  const shaped = runs.map((run) => {
    const f = run.arabic ? arabic : latin;
    const { glyphs, width } = shape(f.bytes, run.text, run.arabic);
    return { font: f.file, glyphs, width, text: run.text };
  });
  // Simplified bidi: runs keep their logical order in an LTR paragraph and are reversed in an RTL one.
  const visual = dir === 'rtl' ? [...shaped].reverse() : shaped;
  const pieces: Piece[] = [];
  let pen = 0;
  for (const s of visual) {
    pieces.push({
      font: s.font,
      text: s.text,
      glyphs: s.glyphs.map((g) => ({ ...g, x: g.x + pen })),
    });
    pen += s.width;
  }
  return { pieces, width: pen, text };
}

/** Greedy word wrap. `measure` returns the width of a string in em. */
export function wrap(text: string, maxWidthEm: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const candidate = line + w;
      if (line.trim() && measure(candidate.trimEnd()) > maxWidthEm) {
        out.push(line.trimEnd());
        line = w.trimStart();
      } else {
        line = candidate;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}
