/**
 * Edit-operation schema, version 1.
 *
 * The editor never changes the PDF while the user works. It records a list of
 * these operations; `apply()` runs the list once on download, in the browser
 * or on a worker. Drafts store the original file plus this list.
 *
 * Coordinates are "page space": PDF points, origin at the top-left corner of
 * the page as the user sees it (rotation applied), y grows downwards. This is
 * MuPDF's page coordinate system, and what the viewer draws.
 *
 * Page numbers are 0-based and refer to the document as it is when the
 * operation runs (operations apply in order, so a deletePage shifts later pages).
 */
import { z } from 'zod';

export const OPS_SCHEMA_VERSION = 1;

const num = z.number().finite();
export const Point = z.tuple([num, num]);
export const Rect = z.tuple([num, num, num, num]).describe('[x0, y0, x1, y1]');
/** Four corners: upper-left, upper-right, lower-left, lower-right (MuPDF order). */
export const Quad = z.tuple([num, num, num, num, num, num, num, num]);
export const Color = z.tuple([num, num, num]).describe('RGB, each 0 to 1');
const opacity = z.number().min(0).max(1);
const pageIndex = z.number().int().min(0);

export const FontSpec = z.object({
  /** "embedded" tries the font already in the PDF first (replaceText/moveText only). */
  source: z.enum(['embedded', 'fallback']).default('fallback'),
  /** Original family name ("Calibri") or a generic one: "sans", "serif", "mono". */
  family: z.string().default('sans'),
  weight: z.number().int().min(100).max(900).default(400),
  italic: z.boolean().default(false),
  /**
   * Id of a font file in `assets` (TTF/OTF): the real family, given by the user or loaded by
   * name. Used for the letters the embedded font lacks, before the bundled look-alikes.
   */
  asset: z.string().optional(),
});

const textStyle = {
  text: z.string(),
  font: FontSpec.default({ source: 'fallback', family: 'sans', weight: 400, italic: false }),
  size: z.number().positive(),
  color: Color.default([0, 0, 0]),
  dir: z.enum(['ltr', 'rtl', 'auto']).default('auto'),
  lineHeight: z.number().positive().default(1.2),
};

export const AddText = z.object({
  type: z.literal('addText'),
  page: pageIndex,
  /**
   * Baseline of the first line. Without `width`: the left end for LTR text, the right end for RTL.
   * With `width`: the left edge of a text box `width` points wide, and lines align inside it.
   */
  at: Point,
  width: z.number().positive().optional(),
  align: z.enum(['start', 'center', 'end']).default('start'),
  ...textStyle,
  opacity: opacity.default(1),
});

export const AddImage = z.object({
  type: z.literal('addImage'),
  page: pageIndex,
  /** Key into the `assets` map passed to apply(): the image file bytes (JPG, PNG, WebP…). */
  asset: z.string(),
  rect: Rect,
  /** Degrees clockwise, around the rect centre. */
  rotate: num.default(0),
  opacity: opacity.default(1),
});

export const PathSegment = z.discriminatedUnion('op', [
  z.object({ op: z.literal('M'), to: Point }),
  z.object({ op: z.literal('L'), to: Point }),
  z.object({ op: z.literal('C'), c1: Point, c2: Point, to: Point }),
  z.object({ op: z.literal('Z') }),
]);

/** Shapes, arrows, freehand drawing and drawn signatures are all paths. */
export const AddPath = z.object({
  type: z.literal('addPath'),
  page: pageIndex,
  segments: z.array(PathSegment).min(2),
  stroke: z
    .object({
      color: Color,
      width: z.number().positive(),
      opacity: opacity.default(1),
      cap: z.enum(['butt', 'round', 'square']).default('round'),
      join: z.enum(['miter', 'round', 'bevel']).default('round'),
    })
    .optional(),
  fill: z.object({ color: Color, opacity: opacity.default(1) }).optional(),
});

/** A white (or coloured) box drawn on top. Hides, does not remove: use deleteText for real removal. */
export const Whiteout = z.object({
  type: z.literal('whiteout'),
  page: pageIndex,
  rect: Rect,
  color: Color.default([1, 1, 1]),
});

export const MarkText = z.object({
  type: z.literal('markText'),
  page: pageIndex,
  kind: z.enum(['highlight', 'underline', 'strikeout']),
  quads: z.array(Quad).min(1),
  color: Color.default([1, 0.85, 0]),
  opacity: opacity.default(1),
});

const existingText = {
  page: pageIndex,
  /** Quads of the original glyphs to remove (from the viewer's text selection). */
  quads: z.array(Quad).min(1),
};

export const DeleteText = z.object({ type: z.literal('deleteText'), ...existingText });

export const ReplaceText = z.object({
  type: z.literal('replaceText'),
  ...existingText,
  ...textStyle,
  align: z.enum(['start', 'center', 'end']).default('start'),
  /** Baseline y of the first line; defaults to the baseline of the original glyphs. */
  baseline: num.optional(),
  fit: z.enum(['shrink', 'wrap', 'overflow']).default('shrink'),
});

export const MoveText = z.object({
  type: z.literal('moveText'),
  ...existingText,
  ...textStyle,
  /** New baseline origin. */
  to: Point,
});

export const InsertBlankPage = z.object({
  type: z.literal('insertBlankPage'),
  /** Index the new page will have. */
  at: pageIndex,
  width: z.number().positive().default(595.28),
  height: z.number().positive().default(841.89),
});
export const DeletePage = z.object({ type: z.literal('deletePage'), page: pageIndex });
export const RotatePage = z.object({
  type: z.literal('rotatePage'),
  page: pageIndex,
  /** Clockwise, added to the current rotation. */
  angle: z.union([z.literal(90), z.literal(180), z.literal(270), z.literal(-90)]),
});
export const MovePage = z.object({ type: z.literal('movePage'), from: pageIndex, to: pageIndex });

export const Op = z.discriminatedUnion('type', [
  AddText,
  AddImage,
  AddPath,
  Whiteout,
  MarkText,
  DeleteText,
  ReplaceText,
  MoveText,
  InsertBlankPage,
  DeletePage,
  RotatePage,
  MovePage,
]);

export const EditList = z.object({
  version: z.literal(OPS_SCHEMA_VERSION),
  ops: z.array(Op),
});

export type Point = z.infer<typeof Point>;
export type Rect = z.infer<typeof Rect>;
export type Quad = z.infer<typeof Quad>;
export type Color = z.infer<typeof Color>;
export type FontSpec = z.infer<typeof FontSpec>;
export type Op = z.infer<typeof Op>;
/** What callers write: defaults may be left out. */
export type OpInput = z.input<typeof Op>;
export type EditList = z.infer<typeof EditList>;
export type OpType = Op['type'];

/** Every operation type, for the E2E coverage check. */
export const OP_TYPES = Op.options.map((o) => o.shape.type.value) as OpType[];
