# Plan 007: Edit PDF, images, forms and notes (Phase 6)

Written and executed on 2026-12-14 on `main`, from commit `9fd170d`.

## Goal

Let people move, resize, rotate, delete and replace images that are already in the PDF, fill and flatten forms, and add sticky notes, on the device.

## What was built

- `packages/pdf-ops/src/images.ts`: a small content-stream reader (MuPDF.js has no content filter) that follows `q`/`Q`/`cm` and clipping paths and finds every image the page content draws (`/Name Do` image XObjects and inline `BI … EI` images). `pageImages(page)` lists them in page space: box, centre, size, rotation, mirroring, pixel size, crop. Images inside form XObjects are not listed (a form can be shared by pages).
- New operations (schema v1, additive):
  - `editImage { page, image, bbox?, rect, rotate, asset? }`: move, resize, rotate or replace. The image is turned and stretched in its own frame (mirrored images stay mirrored) and stays at its place in the drawing order. A cropped image (one cut by a clipping path, such as a round photo) is drawn on top of the page with its crop box moved with it, and the report says so.
  - `deleteImage { page, image, bbox? }`: removes the drawing from the content, not a cover.
  - `fillField { name, value }`: text, check box, radio button, list and combo box values, with appearance streams written by MuPDF.
  - `flattenForm`: bakes the fields into the page content.
  - `addNote { page, at, text, color, author? }`: a standard PDF Text annotation ("Comment" icon).
  - `bbox` lets apply() find the right image if indexes shift; the editor sends image operations last image first.
- `ViewDocument`: `images()`, `imagePng()` (soft mask applied), `fields()`, `render(…, hideImages)` (renders a copy of the page without the images the editor is drawing), `hasForm` in the open result.
- `inspectPdf()`: `fields`, annotation `contents`, and `imageBoxes` with `{ imageBoxes: true }`.
- Editor (`apps/web/src/editor/`):
  - The Edit tool is now "Edit text and images": it outlines images too (`ExistingImages.tsx`). A click turns the image into a `pdfImage` item that moves, resizes, rotates (properties panel), deletes (Delete key) and is replaced ("Replace image"). Copy/paste of such an image makes a new image.
  - `FormFields.tsx`: fields are real inputs over the page (text, multi-line, check box, radio, list). Values are kept in `doc.fields` (autosaved, undoable). "Flatten the form when downloading" is in the properties panel when nothing is selected.
  - Sticky note tool: click to place, type the comment; the comment shows next to the icon when selected.
  - Every icon button shows its name on hover and keyboard focus (`src/components/Tooltips.tsx`, `data-tip`).
  - The phone properties sheet is at most 45% of the screen (was 55%).
- Corpus: `gen-images-handmade.pdf` (`packages/pdf-ops/scripts/corpus-images.ts`), `gen-photo-resume.pdf`, `gen-letterhead-logo.pdf`, `gen-product-catalogue.pdf`, `gen-rotated-images.pdf` (`apps/web/scripts/corpus-html.mjs`, now takes file names and `CHROME_PATH`).

## Verification

- `packages/pdf-ops/test/images-corpus.test.ts`: move, resize, rotate, delete and replace on 10 corpus files with images (50 snapshots).
- `packages/pdf-ops/test/apply.test.ts`: every new operation, including inline, cropped and mirrored images, by-box matching, fill, uncheck, flatten and notes. `view.test.ts`: image list, pixels, render without an image, form fields.
- `apps/web/src/editor/model.test.ts`: the op list for images, notes, fields and flattening.
- E2E: `editor/pdf-images.spec.ts` (move, resize, rotate, delete, replace, cropped image), `editor/forms.spec.ts` (fill, flatten), `editor/notes.spec.ts` (comment, hover labels).
- Run here on desktop Chrome and the Pixel 7 profile: 148 passed, 2 skipped. Firefox and WebKit were not run (not installable in the build container); run `pnpm e2e` on a Mac.
- Manual check still to do (plan "done when"): open a filled form in Acrobat, Chrome and macOS Preview.

## Known limits

- Images inside form XObjects (some Word and InDesign exports) are not editable yet.
- A moved cropped image keeps a rectangular crop (round crops become square) and is drawn on top.
- New form fields cannot be created yet; only existing ones are filled.
