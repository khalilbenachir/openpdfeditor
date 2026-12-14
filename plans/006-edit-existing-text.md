# Plan 006: Edit PDF, existing text (Phase 5)

Written and executed on 2026-12-13 on `main`, from commit `55e33ca`.

## Goal

Let people change, move and delete text that is already in the PDF, in its original style, on the device.

## What was built

- `packages/pdf-ops/src/blocks.ts`: `pageText(page, index)` returns the page's text blocks (paragraphs, headings, table cells) with their style: font family (sans, serif, mono), bold, italic, size, colour, line height, alignment (start, centre, end), right to left, and an `unreadable` flag for text with a broken font map. It also says whether the page is a scan (images and no text). `needsFallback(page, quads, text)` says whether the original font can draw a new text.
  - Lines are re-grouped into paragraphs by size, bold, horizontal overlap, line gap and first-line indent, because MuPDF's own blocks split justified text line by line.
  - Arabic lines are put in reading order by glyph clusters, with the lam-alef fix and Latin runs left to right.
- `ViewDocument.blocks()` and `.needsFallback()`, with worker and engine requests of the same name.
- `apps/web/src/editor/`:
  - `model.ts`: a new `existing` item (original block, new text, size, colour, position, deleted). `toOps()` turns it into `deleteText`, `moveText` or `replaceText` (embedded font, wrap for paragraphs, shrink for single lines), deletions first. Untouched blocks make no operation. Deleting an existing item marks it deleted, so undo works.
  - `ExistingText.tsx`: the Edit text tool outlines every block; a click opens a text box over the block in the matching CSS font. Scanned pages show "This page is an image (a scan)…"; unreadable blocks say so. After an edit, the editor checks the font and shows "a similar font is used" when needed (also in the properties panel).
  - `ItemView.tsx` covers the old text on screen with the background colour sampled around the block and draws the new text.
- Corpus: 20 generated files (two-column, table, aligned letter, sidebar, Arabic, mixed, accents, monospace, colour blocks, small print, landscape, justified, receipt, form labels, unembedded base 14, rotated page, form XObject, offset page box, Ghostscript memo and rotated text). See `corpus/README.md`.

## Verification

- `packages/pdf-ops/test/edit-existing.test.ts`: replace, move and delete on every corpus file (snapshots), and Arabic replacement read back from 4 files.
- `packages/pdf-ops/test/blocks.test.ts`: paragraphs, columns, table cells, alignment, styles, Arabic order, form XObjects, rotated pages, scans.
- `apps/web/src/editor/existing.test.ts`: editable text, and the op list for change, move and delete.
- `apps/web/e2e/editor/existing.spec.ts` on four browsers: change, move, delete with undo, two-column, Arabic, similar-font notice, scanned page notice.

## Follow-up fixes (same day)

- The edit box sampled the page colour from a transparent canvas, so it came out black: colours are now blended with the white sheet.
- The editor loads the PDF's own TrueType/OpenType fonts into the browser (`fontFile` request). Fonts embedded by Word have misaligned tables that browsers refuse, so `repackSfnt` rewrites them; when two fonts share a name, the one with a Unicode map wins. The own font is used only when it has every letter (`needsFallback` with the block's font name), else the same similar font as the PDF.
- One-line, start-aligned text stays on one line and grows to the right (saved with `moveText` at the original start), and keeps the tracking of spaced-out headings.
- Typing a letter the embedded font lacks used to switch the whole text to the similar font. Now only those letters use it (`layoutMixed`), in the PDF and on screen. `sfnt.ts` reads which letters a subset font really has (cmap plus non-empty outlines; Word maps every letter but keeps only used outlines), and the browser font gets that `unicode-range`. The similar font is picked by name (`fontInfo`), so Poppins and Helvetica no longer fall back to a serif.
- Word often embeds fonts as CID subsets with no Unicode map and no 'post' table; browsers refuse those. `embeddedFontFile` now builds a cmap from the PDF's ToUnicode map (and CIDToGIDMap), adds a minimal 'post', and, among fonts with the same name, picks the one that covers the block's text.
- Letters the file's font lacks now use, in order: the real family (free fonts such as Poppins load by name from Fontsource, or the user uploads the font file in the properties panel), then a look-alike with the same widths (Carlito for Calibri, Caladea for Cambria, Liberation for Arial, Times and Courier). The screen and the PDF use the same order.

## Known limits

- A block that mixes styles ("**When:** 10:00") is edited in one style: the block's main font.

- In Arabic lines, brackets and numbers can read in the wrong order ("]2[").
- A first-line indent is lost when a changed paragraph re-wraps.
- Moving keeps the block's width; resizing existing text is not offered.
- OCR for scanned pages is a later phase.
- Bare CFF and Type 1 fonts (LaTeX, Adobe) are not loaded in the browser; the similar font is shown.
- Text copied from edited Word text can contain a stray space inside a word (MuPDF's extractor).
