# Plan 008: Page tools (Phase 7)

Written and executed on 2026-12-14 on `main`, from commit `4c5adf1`.

## Goal

The other launch tools, all on the device and all through `pdf-ops`: Merge, Split, Organize, Compress, Protect, Unlock, PDF to JPG, JPG to PDF and Sign.

## What was built

- `packages/pdf-ops/src/tools.ts` (exported from the main entry):
  - `mergePdfs(inputs)`: grafts every page of each file, one graft map per file so shared fonts and images are copied once. Encrypted inputs take their password.
  - `splitPdf(pdf, options)`: by ranges (one file each, or all in one with `merge`), every N pages, or by size (`maxBytes`; grows each part with a doubling step, so far fewer saves than page by page; one page larger than the limit gets its own file).
  - `organizePdf(pdf, pages)`: reorder, remove, duplicate, rotate (added to the page's own rotation) and add blank pages. Uses `rearrangePages`, so links, outline and form fields stay.
  - `compressPdf(pdf, level)`: `low` only packs the file (`garbage=deduplicate`, object streams, compressed fonts). `recommended` (150 ppi, JPEG 72) and `extreme` (96 ppi, JPEG 50) also scale images down to what their largest drawn size needs (from the page content, `findImageDraws`; a 2000 / 1200 px cap when the image is only in a form XObject) and re-save them as JPEG. Skipped: image masks, soft masks, colour-key masks, `/Decode` arrays, under 8 bits, JBIG2, CCITT, JPX, and anything that would not shrink by 10%. Returns the original bytes when the result is not smaller.
  - `protectPdf(pdf, password)`: AES-256, same open and owner password. `unlockPdf(pdf, password?)`: saves with `decrypt`. MuPDF reads save options as comma-separated text, so passwords cannot contain a comma (checked in the UI and in `checkPassword`).
  - `pdfToJpg(pdf, options)`: pages at a dpi (the UI offers 150 and 300), or the pictures in the pages, each once.
  - `imagesToPdf(images, options)`: one page per picture; page "fit" (the picture's size at its own resolution, 96 ppi when none) or A4 / Letter with orientation (auto, portrait, landscape) and margin. JPGs go in byte for byte. EXIF orientation is read (`jpegOrientation`) and applied in the page content, so phone photos come out upright.
- `packages/pdf-ops/src/ranges.ts` (`@ope/pdf-ops/ranges`) and `errors.ts`: `parsePageRanges` and `PdfOpsError` without MuPDF, so the UI can check what people type on the main thread.
- `apps/web/src/tools/`:
  - `tools.worker.ts` + `client.ts` + `protocol.ts`: a second worker for the tools (typed RPC, byte arrays transferred back). It keeps up to 12 files open for thumbnails.
  - `ToolApp.tsx`: the shared tool page: drop zone, file list (reorder, remove, page count, size, first-page thumbnail), password form for locked files, options panel, working state, result with Download (one file, or a ZIP made with fflate), Back to options and Start over. Every icon button has a hover and focus label. Size limit per tool (100 MB, Merge 200 MB, images 50 MB) with a clear message; larger files go to the server in Phase 8.
  - `defs.tsx`: each tool's options and run function. `Organize.tsx`: page grid with move earlier/later (buttons and drag), rotate, delete, add blank page, rotate all, reset.
  - Pages: `/merge-pdf`, `/split-pdf`, `/organize-pdf`, `/compress-pdf`, `/protect-pdf`, `/unlock-pdf`, `/pdf-to-jpg`, `/jpg-to-pdf`, `/sign-pdf`. The home page lists every tool (`src/tools/list.ts`).
  - Sign: `/sign-pdf` is the editor with only Select, Sign, Initials, Text, Date, Check and Cross (`Editor` takes `tools` and `suffix` props). Its drafts are kept apart from Edit PDF drafts (`sign:` id prefix, `latestDraft(prefix)`).
- Messages for all tools in the six languages (`tools.*`, `signPdf`, `home.tools`). Machine draft, still to be reviewed with the rest in Phase 9.

## Verification

- `packages/pdf-ops/test/tools.test.ts`: 30 tests: page order, page count, rotation, blank pages, form kept, encryption and passwords, image count and boxes, image pixel size and colours after compression, JPG sizes, EXIF orientation, error messages.
- E2E (`apps/web/e2e/tools/`), each checking the downloaded file: merge (order, remove, locked file, not a PDF), split (ranges, ranges in one file, invalid range, every N, by size), organize (move, rotate, delete, blank, rotate all, reset), compress (three levels), protect (comma, mismatch, password works), unlock (wrong and right password, file without password), PDF to JPG (pages normal and high, pictures, no pictures), JPG to PDF (fit, order, A4 margins, Letter portrait, not an image), sign (tool rail, typed signature, `-signed` name), home links and Arabic tool page.
- Run here on desktop Chrome and the Pixel 7 profile: all page tool tests pass (62), and the whole suite on desktop Chrome passes (104). Firefox and WebKit were not run (not installable in the build container); run `pnpm e2e` on a Mac.

## Known limits

- Watermark and page numbers (optional in the plan) are not built.
- Merge does not keep bookmarks (outlines) of the merged files; Split parts do not either.
- Compress converts CMYK and ICC images it shrinks to plain RGB.
- PDF to JPG "pictures" mode skips pictures under 16 px and finds the same picture drawn twice by its pixels.
