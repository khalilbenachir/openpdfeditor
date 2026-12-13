# Plan 003: pdf-ops core (Phase 2)

Written 2026-12-13 against commit `63bb693`, after the spike verdict in `spikes/edit-text/RESULTS.md`. Executed in the same session.

## Goal

One package, `@ope/pdf-ops`, that every surface uses to change PDFs: the editor in the browser (Web Worker) and the server workers (Node). The editor records operations; `apply(pdf, ops)` runs them once on download.

## What was built

- `src/schema.ts`: Zod schema v1 for 12 operations: addText, addImage, addPath (shapes, freehand, drawn signatures), whiteout, markText (highlight, underline, strike-out), deleteText, replaceText, moveText, insertBlankPage, deletePage, rotatePage, movePage. Page-space coordinates (points, top-left origin, rotation applied). `OP_TYPES` lists them for coverage checks.
- `src/apply.ts`: runs an edit list in order and returns `{ pdf, reports }`. Each report says which fonts were used, whether the embedded font had to be replaced, the final size after shrink-to-fit, and warnings. Errors are `PdfOpsError` with the failing operation index.
- Fixes from the spike: redaction by glyph quads inset 20% vertically (not line boxes); embedded font reused only when it has every letter, otherwise a weight and style matched fallback; centre and end alignment; output copied out of WASM memory; right-to-left glyphs written in logical order plus ActualText so Arabic stays searchable.
- `src/fonts.ts` and `fonts/`: Liberation Sans, Serif and Mono (regular, bold, italic, bold-italic; metric-compatible with Arial, Times New Roman, Courier New) and Noto Naskh Arabic (regular, bold). Licences in `fonts/LICENSE-*.txt`.
- `src/text.ts`: run splitting (Arabic and Latin), HarfBuzz shaping, word wrap.
- `src/inspect.ts`: `inspectPdf()` returns page count, sizes, rotation, text lines with fonts, image count and annotations. Used by unit tests and by `apps/web/e2e/helpers/pdf.ts`.
- `src/render.ts`: `renderPage()` to PNG.

## Tests (`pnpm --filter @ope/pdf-ops test`)

- `test/apply.test.ts`: 30 tests, at least one per operation type, checked by reading the output PDF back (text, positions, pixel colours, annotation types, page order). A final test fails if an operation type has no test.
- `test/corpus.test.ts`: a fixed edit list on every file in `corpus/public/`, compared with snapshots. Update with `pnpm --filter @ope/pdf-ops test:update` and review the diff.

## Still open

- Grow the corpus to 20+ files, including real Word, Google Docs and Canva exports and a password-protected file.
- Bidi inside one line is simplified (runs reversed as blocks in RTL paragraphs); a full Unicode bidi pass comes with Phase 5.
- Detecting files whose own text extracts wrongly (broken ToUnicode, seen in the Word Arabic file) belongs in the viewer's text selection (Phase 5).
