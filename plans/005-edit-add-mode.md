# Plan 005: Edit PDF, Add mode (Phase 4)

Written and executed on 2026-12-13 on branch `plan/005-edit-add-mode`, from commit `29dc8e7`.

## Goal

Turn the viewer on `/edit-pdf` into an editor that adds things to a PDF and downloads the result, entirely on the device.

## What was built

- `packages/pdf-ops`: `addText` takes an optional box `width` and `align` (start, centre, end). Caveat (OFL) is the handwriting fallback font. `fetchFontLoader(baseUrl)` loads fonts in the browser. `ViewDocument.highlight(page, from, to)` returns the quads of existing text between two points. `pixelsAt()` samples rendered colours for tests.
- Worker and engine: `apply` (runs the op list on the original bytes) and `highlight` requests. Fonts are copied to `apps/web/public/fonts` by `scripts/copy-fonts.mjs` before `dev` and `build` (ignored by git).
- `apps/web/src/editor/`:
  - `model.ts`: the editor document (pages with source index or blank, rotation; items; image assets), `toOps()` that turns it into a pdf-ops edit list, and an undo/redo reducer (200 steps).
  - `Editor.tsx`: top bar (undo, redo, page navigation, zoom, download), tool rail, shortcuts (Ctrl/Cmd+Z, Shift+Z, Y, C, V, D, S; Delete; arrows nudge 1 pt, Shift+arrows 10 pt; Escape).
  - `PageCanvas.tsx`: one page with its items, hit areas (each item is a focusable button), resize handles, creation by tool, text editing in a textarea that matches the PDF font.
  - `PagePanel.tsx` (reorder, rotate, delete, add blank), `PropertiesPanel.tsx` (a bottom sheet on phones), `SignatureDialog.tsx` (draw, type, upload with white removed; saved signatures in IndexedDB), `drafts.ts` (IndexedDB drafts keyed by the file's SHA-256, autosave 400 ms after a change).
  - Keyboard: choosing a tool with the keyboard places the item in the middle of the current page.
- `EditPdfApp.tsx`: offers "Continue with <file>" on the pick screen and "Restore your changes?" when the same file is opened again.

## Verification

- `pnpm check` (lint, typecheck, unit tests, build).
- `pnpm e2e`: the editor tests in `apps/web/e2e/editor/` on four browsers; see `apps/web/e2e/OPERATIONS.md`.
- pdf-ops corpus snapshot "applies the editor edit list" on every corpus file.

## Known limits

- HEIC opens only where the browser can decode it (Safari). Elsewhere the user sees "This image could not be read".
- Text extracted from the handwriting font can contain extra spaces between letters (MuPDF's extractor and Caveat's spacing).
- Shapes rotate only with their page; free rotation is for images only (properties panel).
