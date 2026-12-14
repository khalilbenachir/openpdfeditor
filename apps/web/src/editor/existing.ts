'use client';

import type { PageText, TextBlock } from '@ope/pdf-ops/view';
import type { PdfEngine } from '@/viewer/engine';
import { loadWebFont, realFamilyCss, realFontsVersion, subscribeRealFonts } from './realFonts';
import { CSS_FAMILY, newId, type ExistingItem, type OriginalText, type RGB } from './model';

/**
 * The text of a block as the user edits it: soft-wrapped lines are joined with
 * spaces (so the text re-wraps in its box), hard breaks (short lines such as an
 * address) stay as new lines. A word split with a hyphen at a line end is joined.
 */
export function editableText(block: Pick<TextBlock, 'lines' | 'size' | 'rtl'>): string {
  const { lines, size, rtl } = block;
  if (lines.length === 1) return lines[0]!.text;
  const right = Math.max(...lines.map((l) => l.bbox[2]));
  const left = Math.min(...lines.map((l) => l.bbox[0]));
  let out = lines[0]!.text;
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1]!;
    const full = rtl ? prev.bbox[0] <= left + size * 2.5 : prev.bbox[2] >= right - size * 2.5;
    const next = lines[i]!.text;
    if (!full) out += '\n' + next;
    else if (/\p{L}-$/u.test(out) && /^\p{Ll}/u.test(next)) out = out.slice(0, -1) + next;
    else out += ' ' + next;
  }
  return out;
}

export function toExistingItem(block: TextBlock, page: string, background: RGB): ExistingItem {
  const text = editableText(block);
  const [x0, y0, x1, y1] = block.bbox;
  return {
    id: newId(),
    page,
    kind: 'existing',
    x: x0,
    y: y0,
    w: x1 - x0,
    h: y1 - y0,
    original: {
      blockId: block.id,
      quads: block.quads,
      bbox: block.bbox,
      text,
      baseline: block.lines[0]!.baseline,
      lines: block.lines.length,
      font: block.font,
      size: block.size,
      color: block.color,
      lineHeight: block.lineHeight,
      align: block.align,
      rtl: block.rtl,
    },
    text,
    size: block.size,
    color: block.color,
    deleted: false,
    fontReplaced: false,
    background,
  };
}

/** Blocks of each page, read once per open file. */
const cache = new WeakMap<PdfEngine, Map<number, Promise<PageText>>>();
export function pageBlocks(engine: PdfEngine, page: number): Promise<PageText> {
  let m = cache.get(engine);
  if (!m) cache.set(engine, (m = new Map()));
  let p = m.get(page);
  if (!p) {
    p = engine.blocks(page);
    m.set(page, p);
    p.catch(() => m!.delete(page));
  }
  return p;
}

/** Colour of the page just outside a box, read from the drawn page canvas. White if unknown. */
export function sampleBackground(
  pageKey: string,
  pageWidth: number,
  [x0, y0, x1, y1]: [number, number, number, number],
): RGB {
  const canvas = document.querySelector<HTMLCanvasElement>(`[data-page-key="${pageKey}"] canvas`);
  const ctx = canvas?.getContext('2d', { willReadFrequently: true });
  if (!canvas || !ctx || !canvas.width) return [1, 1, 1];
  const k = canvas.width / pageWidth;
  const points: [number, number][] = [
    [x0 - 2, y0 - 2],
    [x1 + 2, y0 - 2],
    [x0 - 2, y1 + 2],
    [x1 + 2, y1 + 2],
  ];
  const samples = points
    .map(([x, y]) => [Math.round(x * k), Math.round(y * k)] as const)
    .filter(([x, y]) => x >= 0 && y >= 0 && x < canvas.width && y < canvas.height)
    .map(([x, y]) => {
      // The page is drawn with transparency over a white sheet: blend with white.
      const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data as unknown as number[];
      const k = (a ?? 255) / 255;
      return [r! * k + 255 * (1 - k), g! * k + 255 * (1 - k), b! * k + 255 * (1 - k)];
    });
  if (!samples.length) return [1, 1, 1];
  // The most common colour among the corners (text boxes often touch a line on one side).
  const key = (c: number[]) =>
    c
      .slice(0, 3)
      .map((v) => Math.round(v / 16))
      .join(',');
  const counts = new Map<string, { n: number; c: number[] }>();
  for (const c of samples) {
    const e = counts.get(key(c)) ?? { n: 0, c };
    e.n++;
    counts.set(key(c), e);
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0]!.c;
  return [best[0]! / 255, best[1]! / 255, best[2]! / 255];
}

// ---------- the file's own fonts in the browser ----------

const families = new Map<string, string>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;

/** Load the embedded font called `name` from a page into the browser, once per file. */
let fontsEngine: PdfEngine | null = null;
export function loadFont(
  engine: PdfEngine,
  page: number,
  font: Pick<OriginalText['font'], 'name' | 'bold' | 'italic'>,
): Promise<void> {
  const { name } = font;
  if (engine !== fontsEngine) {
    fontsEngine = engine;
    resetFonts();
  }
  // The full family, for letters the file's subset lacks.
  void loadWebFont(font);
  const key = name;
  let p = loading.get(key);
  if (!p) {
    p = engine
      .fontFile(page, name)
      .then(async (file) => {
        if (!file) return;
        const family = `ope-pdf-${loading.size}-${name.replace(/[^\w-]/g, '')}`;
        // Declared with its real weight and style, so letters the subset lacks come from the
        // bold or italic similar font, as in the saved PDF.
        const face = new FontFace(family, new Uint8Array(file.data), {
          weight: font.bold ? '700' : '400',
          style: font.italic ? 'italic' : 'normal',
          // Only the letters with an outline: the others come from the similar font.
          ...(file.unicodeRange ? { unicodeRange: file.unicodeRange } : {}),
        });
        await face.load();
        document.fonts.add(face);
        families.set(name, family);
        version++;
        listeners.forEach((l) => l());
      })
      // A font the browser refuses: the similar font is used instead.
      .catch(() => undefined);
    loading.set(key, p);
  }
  return p;
}

/** Forget fonts when another file is opened (names can repeat across files). */
function resetFonts() {
  families.clear();
  loading.clear();
  version++;
  listeners.forEach((l) => l());
}

export function subscribeFonts(l: () => void) {
  listeners.add(l);
  const stop = subscribeRealFonts(l);
  return () => {
    listeners.delete(l);
    stop();
  };
}
export const fontsVersion = () => `${version}:${realFontsVersion()}`;

/** CSS for drawing text in the original font: the file's own font when loaded, else a close one. */
export function originalFontCss(font: OriginalText['font']): React.CSSProperties {
  // The file's own font first; letters it lacks (subset fonts hold only the letters the
  // document used) come from the similar font, letter by letter, as in the saved PDF.
  const own = families.get(font.name);
  const real = realFamilyCss(font.name);
  const chain = [
    own && `'${own}'`,
    // Then the real family (loaded by name or uploaded), then a look-alike with the same widths.
    real && `'${real}'`,
    /calibri|carlito/i.test(font.name) && "'OPE Calibri'",
    /cambria|caladea/i.test(font.name) && "'OPE Cambria'",
    CSS_FAMILY[font.family],
  ].filter(Boolean);
  return {
    fontFamily: chain.join(', '),
    fontWeight: font.bold ? 700 : 400,
    fontStyle: font.italic ? 'italic' : 'normal',
    // The own font is declared bold or italic already: never fake it a second time.
    fontSynthesis: own ? 'none' : undefined,
  };
}

let measureCtx: CanvasRenderingContext2D | null = null;
/**
 * Extra space between letters for a one-line block, so text set with wide tracking
 * (spaced-out headings) keeps its look: the original width minus what the font draws.
 */
export function tracking(o: OriginalText, css: React.CSSProperties): number {
  if (o.lines !== 1 || o.text.length < 2) return 0;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return 0;
  measureCtx.font = `${css.fontStyle ?? 'normal'} ${css.fontWeight ?? 400} ${o.size}px ${css.fontFamily}`;
  const natural = measureCtx.measureText(o.text).width;
  const extra = (o.bbox[2] - o.bbox[0] - natural) / o.text.length;
  return extra > o.size * 0.04 ? extra : 0;
}
