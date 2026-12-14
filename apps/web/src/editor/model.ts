/**
 * The editor's document model. While the user works, nothing touches the
 * PDF: the editor keeps a list of pages and a list of items drawn on them.
 * On download, `toOps()` turns this into a pdf-ops edit list that runs once.
 *
 * All coordinates are PDF points in the page's own space (origin top-left,
 * as MuPDF shows the page before any rotation added in the editor).
 */
import type { OpInput } from '@ope/pdf-ops/schema';

export type Rotation = 0 | 90 | 180 | 270;
export type RGB = [number, number, number];
export type FontFamily = 'sans' | 'serif' | 'mono' | 'handwriting';

export type PageEntry = {
  key: string;
  /** Index in the original file, or null for a blank page added in the editor. */
  source: number | null;
  size: [number, number];
  /** Rotation added in the editor, clockwise. */
  rotation: Rotation;
};

type Box = { id: string; page: string; x: number; y: number; w: number; h: number };

export type TextItem = Box & {
  kind: 'text';
  text: string;
  family: FontFamily;
  size: number;
  color: RGB;
  bold: boolean;
  italic: boolean;
  align: 'start' | 'center' | 'end';
  lineHeight: number;
};
export type ImageItem = Box & { kind: 'image'; asset: string; rotate: number; opacity: number };
/** Freehand drawing and drawn signatures. Points are 0..1 inside the box, so resizing scales them. */
export type InkItem = Box & {
  kind: 'ink';
  strokes: [number, number][][];
  color: RGB;
  width: number;
};
export type ShapeItem = Box & {
  kind: 'shape';
  shape: 'rect' | 'ellipse' | 'line' | 'arrow';
  stroke: RGB;
  width: number;
  fill: RGB | null;
  /** For lines and arrows: which corners they join. false = top-left to bottom-right. */
  flipX: boolean;
  flipY: boolean;
};
export type SymbolItem = Box & { kind: 'symbol'; symbol: 'check' | 'cross' | 'dot'; color: RGB };
export type WhiteoutItem = Box & { kind: 'whiteout' };
/** Text that was already in the PDF, as read by pdf-ops (pageText). */
export type OriginalText = {
  blockId: string;
  quads: number[][];
  bbox: [number, number, number, number];
  text: string;
  /** Baseline of the first line. */
  baseline: number;
  lines: number;
  font: { name: string; family: 'sans' | 'serif' | 'mono'; bold: boolean; italic: boolean };
  size: number;
  color: RGB;
  lineHeight: number;
  align: 'start' | 'center' | 'end';
  rtl: boolean;
};

/**
 * An existing text block the user changed, moved or deleted. The box (x, y, w, h)
 * starts at the original position; `text`, `size` and `color` start as the original.
 */
export type ExistingItem = Box & {
  kind: 'existing';
  original: OriginalText;
  text: string;
  size: number;
  color: RGB;
  deleted: boolean;
  /** The original font cannot draw the new text, so a similar one is used. */
  fontReplaced: boolean;
  /** Background colour behind the text, sampled from the page, used to hide the old text on screen. */
  background: RGB;
};

/**
 * An image that was already in the PDF. The box (x, y, w, h) is the image's own box
 * before rotation, as pdf-ops pageImages() gives it; `rotate` is its rotation.
 */
export type PdfImageItem = Box & {
  kind: 'pdfImage';
  original: {
    /** Index among the images of the page (pageImages() order). */
    index: number;
    bbox: [number, number, number, number];
    x: number;
    y: number;
    w: number;
    h: number;
    rotate: number;
    flipped: boolean;
    /** Box of the clip that crops the image (page space), or null. It moves with the image. */
    clip: [number, number, number, number] | null;
  };
  rotate: number;
  deleted: boolean;
  /** Asset with the image's pixels, to show it on screen while it moves. */
  preview: string;
  /** Asset of a new picture chosen by the user, or null. */
  replace: string | null;
};

/** A sticky note: an icon on the page that opens a comment (a PDF "Text" annotation). */
export type NoteItem = Box & { kind: 'note'; text: string; color: RGB };

export type BoxItem =
  | TextItem
  | ImageItem
  | InkItem
  | ShapeItem
  | SymbolItem
  | WhiteoutItem
  | ExistingItem
  | PdfImageItem
  | NoteItem;
/** Highlight, underline or strike-out on existing text. Fixed to the text, so not movable. */
export type MarkItem = {
  id: string;
  page: string;
  kind: 'mark';
  mark: 'highlight' | 'underline' | 'strikeout';
  quads: number[][];
  color: RGB;
};
export type Item = BoxItem | MarkItem;

export type Asset = { bytes: Uint8Array; mime: string };

export type EditorDoc = {
  pages: PageEntry[];
  /** Drawing order: later items are on top. */
  items: Item[];
  assets: Record<string, Asset>;
  /** Form field values the user changed, by full field name. */
  fields?: Record<string, string | boolean>;
  /** Turn the form into plain content on download. */
  flatten?: boolean;
};

/** Size of a sticky-note icon on the page, in points (as in pdf-ops). */
export const NOTE_SIZE = 20;

export const isBox = (item: Item): item is BoxItem => item.kind !== 'mark';

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function initialDoc(sizes: [number, number][]): EditorDoc {
  return {
    pages: sizes.map((size, i) => ({ key: `p${i}`, source: i, size, rotation: 0 })),
    items: [],
    assets: {},
  };
}

// ---------- fonts on screen and in the PDF ----------

/** Ascent and descent (em) of the fonts the browser and the PDF both use. */
const METRICS: Record<FontFamily, [number, number]> = {
  sans: [0.905, 0.212],
  serif: [0.891, 0.216],
  mono: [0.833, 0.3],
  handwriting: [0.96, 0.3],
};

export const CSS_FAMILY: Record<FontFamily, string> = {
  sans: "'OPE Sans', 'OPE Arabic', sans-serif",
  serif: "'OPE Serif', 'OPE Arabic', serif",
  mono: "'OPE Mono', 'OPE Arabic', monospace",
  handwriting: "'OPE Hand', 'OPE Arabic', cursive",
};

/** Distance from the top of a text box to the first baseline, matching CSS line boxes. */
export function firstBaseline(item: Pick<TextItem, 'family' | 'size' | 'lineHeight'>): number {
  const [asc, desc] = METRICS[item.family];
  return (item.lineHeight * item.size - (asc + desc) * item.size) / 2 + asc * item.size;
}

// ---------- items to operations ----------

type Pt = [number, number];
type Segment = { op: 'M' | 'L'; to: Pt } | { op: 'C'; c1: Pt; c2: Pt; to: Pt } | { op: 'Z' };

function ellipse(x: number, y: number, w: number, h: number): Segment[] {
  const k = 0.5523;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  return [
    { op: 'M', to: [cx + rx, cy] },
    { op: 'C', c1: [cx + rx, cy + k * ry], c2: [cx + k * rx, cy + ry], to: [cx, cy + ry] },
    { op: 'C', c1: [cx - k * rx, cy + ry], c2: [cx - rx, cy + k * ry], to: [cx - rx, cy] },
    { op: 'C', c1: [cx - rx, cy - k * ry], c2: [cx - k * rx, cy - ry], to: [cx, cy - ry] },
    { op: 'C', c1: [cx + k * rx, cy - ry], c2: [cx + rx, cy - k * ry], to: [cx + rx, cy] },
    { op: 'Z' },
  ];
}

/** Line end points of a line or arrow shape. */
export function lineEnds(s: Pick<ShapeItem, 'x' | 'y' | 'w' | 'h' | 'flipX' | 'flipY'>): [Pt, Pt] {
  const x1 = s.flipX ? s.x + s.w : s.x;
  const x2 = s.flipX ? s.x : s.x + s.w;
  const y1 = s.flipY ? s.y + s.h : s.y;
  const y2 = s.flipY ? s.y : s.y + s.h;
  return [
    [x1, y1],
    [x2, y2],
  ];
}

/** Arrow head lines at the end point. */
export function arrowHead([x1, y1]: Pt, [x2, y2]: Pt, width: number): [Pt, Pt] {
  const len = Math.max(8, width * 4);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const a = (d: number): Pt => [x2 - len * Math.cos(angle + d), y2 - len * Math.sin(angle + d)];
  return [a(Math.PI / 7), a(-Math.PI / 7)];
}

/** Symbol drawings in a unit box: strokes, or a filled dot. */
export const SYMBOLS: Record<SymbolItem['symbol'], Pt[][]> = {
  check: [
    [
      [0.12, 0.55],
      [0.4, 0.85],
      [0.9, 0.15],
    ],
  ],
  cross: [
    [
      [0.15, 0.15],
      [0.85, 0.85],
    ],
    [
      [0.85, 0.15],
      [0.15, 0.85],
    ],
  ],
  dot: [],
};

const inBox = (b: Box, [u, v]: Pt): Pt => [b.x + u * b.w, b.y + v * b.h];

/** Has the user changed this existing text in any way? */
export function isChanged(item: ExistingItem): boolean {
  const o = item.original;
  return (
    item.deleted ||
    item.text !== o.text ||
    Math.abs(item.x - o.bbox[0]) > 0.01 ||
    Math.abs(item.y - o.bbox[1]) > 0.01 ||
    item.size !== o.size ||
    item.color.some((c, i) => Math.abs(c - o.color[i]!) > 0.001)
  );
}

/** Has the user moved, resized, turned, replaced or deleted this image? */
export function isImageChanged(item: PdfImageItem): boolean {
  const o = item.original;
  const d = (a: number, b: number) => Math.abs(a - b) > 0.01;
  return (
    item.deleted ||
    item.replace !== null ||
    d(item.x, o.x) ||
    d(item.y, o.y) ||
    d(item.w, o.w) ||
    d(item.h, o.h) ||
    d(item.rotate, o.rotate)
  );
}

function imageOps(item: PdfImageItem, page: number): OpInput[] {
  if (!isImageChanged(item)) return [];
  const ref = { page, image: item.original.index, bbox: item.original.bbox };
  if (item.deleted) return [{ type: 'deleteImage', ...ref }];
  return [
    {
      type: 'editImage',
      ...ref,
      rect: [item.x, item.y, item.x + item.w, item.y + item.h],
      rotate: item.rotate,
      ...(item.replace ? { asset: item.replace } : {}),
    },
  ];
}

function existingOps(item: ExistingItem, page: number, fonts: RealFonts): OpInput[] {
  if (!isChanged(item)) return [];
  const o = item.original;
  const quads = o.quads as [number, number, number, number, number, number, number, number][];
  if (item.deleted || !item.text.trim()) return [{ type: 'deleteText', page, quads }];
  const style = {
    text: item.text,
    size: item.size,
    color: item.color,
    lineHeight: o.lineHeight,
    dir: o.rtl ? ('rtl' as const) : ('auto' as const),
    font: {
      source: 'embedded' as const,
      family: o.font.name,
      weight: o.font.bold ? 700 : 400,
      italic: o.font.italic,
      // The real family (loaded by name or uploaded) draws letters the file's subset lacks.
      ...(fonts(o.font.name) ? { asset: fontAssetId(o.font.name) } : {}),
    },
  };
  const dx = item.x - o.bbox[0];
  const dy = item.y - o.bbox[1];
  // A one-line, start-aligned block (most lines in a résumé or a letter) may grow past its
  // old end, like typing in a word processor, so draw it from the same start point.
  const growLine = o.lines === 1 && o.align === 'start' && !item.text.includes('\n');
  if (growLine || Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
    // moveText anchors the first baseline at its start edge (the right end for Arabic).
    const startX = o.rtl ? o.bbox[2] + dx : o.bbox[0] + dx;
    return [{ type: 'moveText', page, quads, ...style, to: [startX, o.baseline + dy] }];
  }
  return [
    {
      type: 'replaceText',
      page,
      quads,
      ...style,
      align: o.align,
      baseline: o.baseline,
      fit: o.lines > 1 ? 'wrap' : 'shrink',
    },
  ];
}

function itemOps(item: Item, page: number, fonts: RealFonts): OpInput[] {
  switch (item.kind) {
    case 'existing':
      return existingOps(item, page, fonts);
    case 'pdfImage':
      return imageOps(item, page);
    case 'note':
      return [{ type: 'addNote', page, at: [item.x, item.y], text: item.text, color: item.color }];
    case 'text':
      return [
        {
          type: 'addText',
          page,
          at: [item.x, item.y + firstBaseline(item)],
          width: item.w,
          align: item.align,
          text: item.text,
          size: item.size,
          color: item.color,
          lineHeight: item.lineHeight,
          font: {
            source: 'fallback',
            family: item.family,
            weight: item.bold ? 700 : 400,
            italic: item.italic,
          },
        },
      ];
    case 'image':
      return [
        {
          type: 'addImage',
          page,
          asset: item.asset,
          rect: [item.x, item.y, item.x + item.w, item.y + item.h],
          rotate: item.rotate,
          opacity: item.opacity,
        },
      ];
    case 'ink':
      return [
        {
          type: 'addPath',
          page,
          segments: item.strokes.flatMap((stroke) =>
            stroke.map((p, i) => ({ op: i === 0 ? 'M' : 'L', to: inBox(item, p) }) as Segment),
          ),
          stroke: { color: item.color, width: item.width, cap: 'round', join: 'round' },
        },
      ];
    case 'shape': {
      const stroke = {
        color: item.stroke,
        width: item.width,
        cap: 'round' as const,
        join: 'round' as const,
      };
      if (item.shape === 'rect' || item.shape === 'ellipse') {
        const segments: Segment[] =
          item.shape === 'ellipse'
            ? ellipse(item.x, item.y, item.w, item.h)
            : [
                { op: 'M', to: [item.x, item.y] },
                { op: 'L', to: [item.x + item.w, item.y] },
                { op: 'L', to: [item.x + item.w, item.y + item.h] },
                { op: 'L', to: [item.x, item.y + item.h] },
                { op: 'Z' },
              ];
        return [
          {
            type: 'addPath',
            page,
            segments,
            stroke: item.width > 0 ? stroke : undefined,
            fill: item.fill ? { color: item.fill } : undefined,
          },
        ];
      }
      const [a, b] = lineEnds(item);
      const segments: Segment[] = [
        { op: 'M', to: a },
        { op: 'L', to: b },
      ];
      if (item.shape === 'arrow') {
        const [h1, h2] = arrowHead(a, b, item.width);
        segments.push({ op: 'M', to: h1 }, { op: 'L', to: b }, { op: 'L', to: h2 });
      }
      return [{ type: 'addPath', page, segments, stroke }];
    }
    case 'symbol': {
      if (item.symbol === 'dot') {
        const r = Math.min(item.w, item.h) * 0.3;
        return [
          {
            type: 'addPath',
            page,
            segments: ellipse(item.x + item.w / 2 - r, item.y + item.h / 2 - r, 2 * r, 2 * r),
            fill: { color: item.color },
          },
        ];
      }
      return [
        {
          type: 'addPath',
          page,
          segments: SYMBOLS[item.symbol].flatMap((stroke) =>
            stroke.map((p, i) => ({ op: i === 0 ? 'M' : 'L', to: inBox(item, p) }) as Segment),
          ),
          stroke: {
            color: item.color,
            width: Math.max(1, Math.min(item.w, item.h) * 0.12),
            cap: 'round',
            join: 'round',
          },
        },
      ];
    }
    case 'whiteout':
      return [{ type: 'whiteout', page, rect: [item.x, item.y, item.x + item.w, item.y + item.h] }];
    case 'mark':
      return [
        {
          type: 'markText',
          page,
          kind: item.mark,
          quads: item.quads as [number, number, number, number, number, number, number, number][],
          color: item.color,
        },
      ];
  }
}

/**
 * Turn the editor document into one pdf-ops edit list. Order: add blank pages
 * at the end, draw every item on its page, rotate, then delete and reorder
 * pages to match the page panel.
 */
/** Font files of the real families, by PDF font name. */
export type RealFonts = (name: string) => Uint8Array | undefined;
export const fontAssetId = (name: string) => `font:${name}`;

export function toOps(
  doc: EditorDoc,
  originalPageCount: number,
  fonts: RealFonts = () => undefined,
): { ops: OpInput[]; assets: Record<string, Uint8Array> } {
  const ops: OpInput[] = [];
  const work = new Map<string, number>();
  let next = originalPageCount;
  for (const p of doc.pages) {
    if (p.source === null) {
      ops.push({ type: 'insertBlankPage', at: next, width: p.size[0], height: p.size[1] });
      work.set(p.key, next++);
    } else {
      work.set(p.key, p.source);
    }
  }
  // Images already in the file first, each page from its last image down, so removing
  // one does not shift the position of the next.
  const images = doc.items
    .filter((i): i is PdfImageItem => i.kind === 'pdfImage')
    .sort((a, b) => b.original.index - a.original.index);
  for (const item of images) {
    const page = work.get(item.page);
    if (page !== undefined) ops.push(...imageOps(item, page));
  }
  // Existing text next: removing old glyphs must not touch anything drawn on top.
  // Deletions go first: every later redaction rewrites the page, and text drawn before it
  // can come back with odd spacing when copied.
  const existing = doc.items
    .filter((i): i is ExistingItem => i.kind === 'existing')
    .sort(
      (a, b) => Number(!(a.deleted || !a.text.trim())) - Number(!(b.deleted || !b.text.trim())),
    );
  const rest = doc.items.filter((i) => i.kind !== 'existing' && i.kind !== 'pdfImage');
  for (const item of [...existing, ...rest]) {
    const page = work.get(item.page);
    if (page !== undefined) ops.push(...itemOps(item, page, fonts));
  }
  for (const [name, value] of Object.entries(doc.fields ?? {})) {
    ops.push({ type: 'fillField', name, value });
  }
  if (doc.flatten) ops.push({ type: 'flattenForm' });
  for (const p of doc.pages) {
    if (p.rotation)
      ops.push({ type: 'rotatePage', page: work.get(p.key)!, angle: p.rotation as 90 | 180 | 270 });
  }
  const target = doc.pages.map((p) => work.get(p.key)!);
  const current = [...Array(next).keys()];
  for (let i = current.length - 1; i >= 0; i--) {
    if (!target.includes(current[i]!)) {
      ops.push({ type: 'deletePage', page: i });
      current.splice(i, 1);
    }
  }
  target.forEach((t, i) => {
    const pos = current.indexOf(t);
    if (pos !== i) {
      ops.push({ type: 'movePage', from: pos, to: i });
      current.splice(pos, 1);
      current.splice(i, 0, t);
    }
  });
  const assets: Record<string, Uint8Array> = {};
  for (const item of doc.items) {
    if (item.kind === 'image') assets[item.asset] = doc.assets[item.asset]!.bytes;
    if (item.kind === 'pdfImage' && item.replace && !item.deleted)
      assets[item.replace] = doc.assets[item.replace]!.bytes;
    if (item.kind === 'existing' && fonts(item.original.font.name))
      assets[fontAssetId(item.original.font.name)] = fonts(item.original.font.name)!;
  }
  return { ops, assets };
}

// ---------- history ----------

export type History = { doc: EditorDoc; past: EditorDoc[]; future: EditorDoc[] };

export type HistoryAction =
  /** Replace the document. `record: false` for live updates while dragging (after a checkpoint). */
  | { type: 'set'; doc: EditorDoc; record?: boolean }
  /** Save the current document as an undo step before a drag starts. */
  | { type: 'checkpoint' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'load'; doc: EditorDoc };

const LIMIT = 200;

export function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case 'set':
      if (a.record === false) return { ...h, doc: a.doc };
      return { doc: a.doc, past: [...h.past, h.doc].slice(-LIMIT), future: [] };
    case 'checkpoint':
      return { ...h, past: [...h.past, h.doc].slice(-LIMIT), future: [] };
    case 'undo': {
      const prev = h.past[h.past.length - 1];
      return prev ? { doc: prev, past: h.past.slice(0, -1), future: [h.doc, ...h.future] } : h;
    }
    case 'redo': {
      const [next, ...rest] = h.future;
      return next ? { doc: next, past: [...h.past, h.doc], future: rest } : h;
    }
    case 'load':
      return { doc: a.doc, past: [], future: [] };
  }
}

// ---------- item helpers ----------

export function updateItem(doc: EditorDoc, id: string, patch: Partial<Item>): EditorDoc {
  return {
    ...doc,
    items: doc.items.map((it) => (it.id === id ? ({ ...it, ...patch } as Item) : it)),
  };
}

/** Items that stand for something already in the file: removing them marks them deleted. */
const fromFile = (it: Item) => it.kind === 'existing' || it.kind === 'pdfImage';

/** Remove items. Existing text and images are marked deleted instead, so the originals go too. */
export function removeItems(doc: EditorDoc, ids: Set<string>): EditorDoc {
  return {
    ...doc,
    items: doc.items
      .filter((it) => !ids.has(it.id) || fromFile(it))
      .map((it) => (ids.has(it.id) && fromFile(it) ? ({ ...it, deleted: true } as Item) : it)),
  };
}

/**
 * Copies of items for paste and duplicate. A copy of an image from the file is a new
 * image (the original stays where it is); text from the file cannot be copied.
 */
export function copyItems(items: Item[], offset: number): Item[] {
  return items.flatMap((i): Item[] => {
    if (i.kind === 'existing') return [];
    if (i.kind === 'pdfImage') {
      if (i.deleted) return [];
      return [
        {
          id: newId(),
          page: i.page,
          kind: 'image',
          asset: i.replace ?? i.preview,
          x: i.x + offset,
          y: i.y + offset,
          w: i.w,
          h: i.h,
          rotate: i.rotate,
          opacity: 1,
        },
      ];
    }
    return [
      isBox(i) ? { ...i, id: newId(), x: i.x + offset, y: i.y + offset } : { ...i, id: newId() },
    ];
  });
}

/** Move items one step up or down in drawing order, or to the top or bottom. */
export function reorder(
  doc: EditorDoc,
  ids: Set<string>,
  where: 'forward' | 'backward' | 'front' | 'back',
): EditorDoc {
  const items = [...doc.items];
  if (where === 'front' || where === 'back') {
    const moving = items.filter((i) => ids.has(i.id));
    const rest = items.filter((i) => !ids.has(i.id));
    return { ...doc, items: where === 'front' ? [...rest, ...moving] : [...moving, ...rest] };
  }
  const order = where === 'forward' ? [...items.keys()].reverse() : [...items.keys()];
  for (const i of order) {
    const j = where === 'forward' ? i + 1 : i - 1;
    if (ids.has(items[i]!.id) && j >= 0 && j < items.length && !ids.has(items[j]!.id)) {
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
  }
  return { ...doc, items };
}

/** Align the selected boxes to each other. */
export function align(
  doc: EditorDoc,
  ids: Set<string>,
  how: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom',
): EditorDoc {
  const boxes = doc.items.filter((i): i is BoxItem => ids.has(i.id) && isBox(i));
  if (boxes.length < 2) return doc;
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return {
    ...doc,
    items: doc.items.map((it) => {
      if (!ids.has(it.id) || !isBox(it)) return it;
      switch (how) {
        case 'left':
          return { ...it, x: left };
        case 'right':
          return { ...it, x: right - it.w };
        case 'center':
          return { ...it, x: (left + right - it.w) / 2 };
        case 'top':
          return { ...it, y: top };
        case 'bottom':
          return { ...it, y: bottom - it.h };
        case 'middle':
          return { ...it, y: (top + bottom - it.h) / 2 };
      }
    }),
  };
}
