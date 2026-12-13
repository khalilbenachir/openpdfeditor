# Plan 004: PDF viewer (Phase 3)

Written 2026-12-13 against commit `2a3547f`. Executed in the same session.

## Goal

Open a PDF on `/[locale]/edit-pdf` fast, scroll it smoothly, and keep the file on the device.

## What was built

- `packages/pdf-ops/src/view.ts` (`@ope/pdf-ops/view`): `ViewDocument` opens a file (with password), lists page sizes, renders a page to RGBA pixels (capped at 16 million pixels), and returns text lines with a right-to-left flag. Read-only.
- `apps/web/src/viewer/pdf.worker.ts`: MuPDF runs in a module Web Worker. Requests are queued one per task, so the page can cancel renders for pages that scrolled away. Opening a new file drops all pending work.
- `apps/web/src/viewer/engine.ts`: promise API over the worker (`open`, `render` with an `AbortSignal`, `text`). The worker starts when the tool page mounts, so the WASM never loads on landing pages.
- `apps/web/src/viewer/layout.ts`: page offsets, visible range (binary search), current page, fit-width and fit-page scales, zoom steps. Unit-tested.
- Components: `EditPdfApp` (drop zone, file picker, password form, errors), `Viewer` (toolbar, keyboard, zoom that keeps the same spot in view), `PageView` (canvas at device pixel ratio, re-rendered sharper 120 ms after zoom settles), `TextLayer` (invisible, stretched text for selection and screen readers), `Thumbnails` (virtualized side panel; an overlay on phones).
- Keyboard: Page Down / Page Up (or Alt+arrows) move one page, Ctrl/Cmd+Home/End go to first/last, Ctrl/Cmd + / - / 0 zoom.
- All strings in `messages/{en,fr,es,pt,nl,ar}.json` under `editPdf`. Page numbers and percentages use `Intl`.
- `next.config.ts` aliases Node's `module` to a stub in browser builds, because MuPDF's loader has a Node-only branch Turbopack would otherwise try to resolve.
- New corpus file `corpus/public/password-protected.pdf` (the invoice, AES-256, password `openpdfeditor`).

## Tests

- `apps/web/e2e/viewer.spec.ts`: open with selectable text, first-page time on the 492-page file, only nearby pages in the DOM, page box / buttons / keyboard navigation, zoom, thumbnails, password (wrong then right), not-a-PDF error, Arabic RTL, and no long tasks over 50 ms while scrolling 492 pages. Passes on Chromium, Firefox, WebKit and mobile (Pixel 7).
- `packages/pdf-ops/test/view.test.ts`: sizes, render size and cap, RTL text lines, password states, non-PDF input.

## Measured (Chromium, production build, M-series Mac)

- 492-page, 6 MB file: first page drawn 242 ms after choosing it (target under 1 s for 10 MB).
- Scrolling 40 × 400 px through it: zero long tasks.

## Still open

- Measure on a mid-range Windows laptop and a mid-range Android phone (Phase 11 launch checks).
- Pinch zoom on touch screens (browser zoom works today).
- Cache recently rendered pages to avoid re-rendering when scrolling back.
