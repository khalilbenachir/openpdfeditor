# End-to-end coverage by operation

Every operation needs an E2E test that opens a real corpus PDF, performs the action through the UI, downloads the result and checks the output PDF with `inspectPdf` (and `pixelsAt` for drawings). An operation is not done until its row says PASS. Tests run on chromium, firefox, webkit and a Pixel 7.

| Operation                                                                                                     | Test file                              | Status                                                     |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| Add text (position, multi-line, font/size/bold/italic, handwriting, centre)                                   | `editor/text.spec.ts`                  | PASS                                                       |
| Add image (PNG, WebP converted, unreadable file error)                                                        | `editor/image.spec.ts`                 | PASS (WebP skipped on webkit, which cannot make one)       |
| Freehand drawing                                                                                              | `editor/draw.spec.ts`                  | PASS                                                       |
| Shapes: rectangle, ellipse, line, arrow                                                                       | `editor/draw.spec.ts`                  | PASS                                                       |
| Whiteout                                                                                                      | `editor/draw.spec.ts`                  | PASS                                                       |
| Highlight, underline, strike-out existing text                                                                | `editor/marks.spec.ts`                 | PASS                                                       |
| Symbols: check, cross, dot; date                                                                              | `editor/symbols.spec.ts`               | PASS                                                       |
| Sign: draw, type, upload, initials, saved signature                                                           | `editor/sign.spec.ts`                  | PASS                                                       |
| Move, resize, multi-select + align, copy/paste, nudge, delete, z-order                                        | `editor/select.spec.ts`                | PASS                                                       |
| Pages: add blank, rotate, delete, reorder                                                                     | `editor/pages.spec.ts`                 | PASS                                                       |
| Undo / redo (buttons, keyboard, page deletion)                                                                | `editor/history.spec.ts`               | PASS                                                       |
| Autosave: restore after reload, restore or start over on reopen                                               | `editor/autosave.spec.ts`              | PASS                                                       |
| Keyboard only: add text → move → download                                                                     | `editor/keyboard.spec.ts`              | PASS (skipped on the phone)                                |
| Edit existing text: change, move, delete (incl. Arabic, two-column, similar-font notice, scanned page notice) | `editor/existing.spec.ts`              | PASS                                                       |
| Images in the file: move, resize, rotate, delete, replace, cropped image                                      | `editor/pdf-images.spec.ts`            | PASS (chromium, mobile)                                    |
| Forms: fill text and check boxes, flatten                                                                     | `editor/forms.spec.ts`                 | PASS (chromium, mobile)                                    |
| Sticky note (comment), hover labels on icon buttons                                                           | `editor/notes.spec.ts`                 | PASS (chromium, mobile; hover skipped on the phone)        |
| Merge: order, remove, locked file, not a PDF                                                                  | `tools/merge.spec.ts`                  | PASS (chromium, mobile)                                    |
| Split: by ranges, ranges in one file, every N pages, by size                                                  | `tools/split.spec.ts`                  | PASS (chromium, mobile)                                    |
| Organize: move, rotate, delete, blank page, rotate all, reset                                                 | `tools/organize.spec.ts`               | PASS (chromium, mobile)                                    |
| Compress: extreme, recommended, low                                                                           | `tools/compress.spec.ts`               | PASS (chromium, mobile)                                    |
| Protect and Unlock                                                                                            | `tools/protect.spec.ts`                | PASS (chromium, mobile)                                    |
| PDF to JPG: pages (normal, high), pictures in the PDF                                                         | `tools/pdf-to-jpg.spec.ts`             | PASS (chromium, mobile)                                    |
| JPG to PDF: fit, A4 with margin, Letter portrait, not an image                                                | `tools/jpg-to-pdf.spec.ts`             | PASS (chromium, mobile)                                    |
| Sign PDF (signing tools only)                                                                                 | `tools/sign.spec.ts`                   | PASS (chromium, mobile)                                    |
| Word to PDF (server): report, Arabic, polling fallback, stages, wrong type, broken file, limit messages       | `server/word-to-pdf.spec.ts`           | PASS (chromium, with `docker compose up` and E2E_SERVER=1) |
| Large-file server fallback of every page tool option                                                          | `tools/*.spec.ts` as `chromium-server` | PASS (E2E_SERVER=1)                                        |
| Sign in by email link (once only, Arabic), sign out | `account/account.spec.ts` | PASS (E2E_ACCOUNTS=1, chromium) |
| Paywall off / soft (banner) / on (sign-in prompt in tools and editor) | `account/account.spec.ts` | PASS (E2E_ACCOUNTS=1, chromium) |
| Basic plan limits: files per day, file size | `account/account.spec.ts` | PASS (E2E_ACCOUNTS=1, chromium) |
| Subscribe (test checkout), cancel, keep plan, save to my files, delete account | `account/account.spec.ts` | PASS (E2E_ACCOUNTS=1, chromium; Paddle sandbox still to try by hand) |
