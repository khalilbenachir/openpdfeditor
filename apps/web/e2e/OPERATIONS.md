# End-to-end coverage by operation

Every operation needs an E2E test that opens a real corpus PDF, performs the action through the UI, downloads the result and checks the output PDF with `inspectPdf` (and `pixelsAt` for drawings). An operation is not done until its row says PASS. Tests run on chromium, firefox, webkit and a Pixel 7.

| Operation                                                                                                     | Test file                 | Status                                               |
| ------------------------------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------- |
| Add text (position, multi-line, font/size/bold/italic, handwriting, centre)                                   | `editor/text.spec.ts`     | PASS                                                 |
| Add image (PNG, WebP converted, unreadable file error)                                                        | `editor/image.spec.ts`    | PASS (WebP skipped on webkit, which cannot make one) |
| Freehand drawing                                                                                              | `editor/draw.spec.ts`     | PASS                                                 |
| Shapes: rectangle, ellipse, line, arrow                                                                       | `editor/draw.spec.ts`     | PASS                                                 |
| Whiteout                                                                                                      | `editor/draw.spec.ts`     | PASS                                                 |
| Highlight, underline, strike-out existing text                                                                | `editor/marks.spec.ts`    | PASS                                                 |
| Symbols: check, cross, dot; date                                                                              | `editor/symbols.spec.ts`  | PASS                                                 |
| Sign: draw, type, upload, initials, saved signature                                                           | `editor/sign.spec.ts`     | PASS                                                 |
| Move, resize, multi-select + align, copy/paste, nudge, delete, z-order                                        | `editor/select.spec.ts`   | PASS                                                 |
| Pages: add blank, rotate, delete, reorder                                                                     | `editor/pages.spec.ts`    | PASS                                                 |
| Undo / redo (buttons, keyboard, page deletion)                                                                | `editor/history.spec.ts`  | PASS                                                 |
| Autosave: restore after reload, restore or start over on reopen                                               | `editor/autosave.spec.ts` | PASS                                                 |
| Keyboard only: add text → move → download                                                                     | `editor/keyboard.spec.ts` | PASS (skipped on the phone)                          |
| Edit existing text: change, move, delete (incl. Arabic, two-column, similar-font notice, scanned page notice) | `editor/existing.spec.ts` | PASS                                                 |
| Images in the file: move, resize, rotate, delete, replace, cropped image                                      | `editor/pdf-images.spec.ts` | PASS (chromium, mobile)                             |
| Forms: fill text and check boxes, flatten                                                                     | `editor/forms.spec.ts`    | PASS (chromium, mobile)                              |
| Sticky note (comment), hover labels on icon buttons                                                           | `editor/notes.spec.ts`    | PASS (chromium, mobile; hover skipped on the phone)  |
