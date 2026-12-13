# Spike results: editing existing text with MuPDF.js

Run on 2026-12-13 with `mupdf` 1.28.6 (WASM, in Node 24) and `harfbuzzjs` 1.6.4. Reproduce with `./fetch-fonts.sh` (once) then `pnpm --filter spike-edit-text start`; before/after PNGs and edited PDFs land in `out/` (git-ignored).

What the script does on each file: it finds the first page with text, picks the longest line, redacts that line's text (images and line art kept), then draws "Edited by OpenPDFEditor 123" (Arabic files: "تم التعديل بواسطة المحرر") at the same baseline. It uses (a) the embedded font if it has every glyph, (b) a metric-compatible fallback (Arimo, Tinos, Cousine), or (c) Noto Naskh Arabic. Fallback and Arabic text is shaped with HarfBuzz. If the text is too wide, the font size shrinks to fit. Finally it re-opens the saved file and checks that the old text is gone and the new text can be extracted.

## Results

| File | Pages | Made by | Font found | Path used | Old text gone? | New text looks right? | Notes |
|------|------:|---------|-----------|-----------|----------------|-----------------------|-------|
| irs-w9-form.pdf (form) | 6 | Adobe Designer 6.5 | HelveticaNeueLTStd-Roman 7 pt | a: embedded | yes | yes | Exact font reused. Form box lines untouched. |
| nist-sp800-63b-large.pdf | 80 | Adobe PDF Library 15 | Calibri 11 pt | a: embedded | yes | yes | Exact font reused. |
| nist-sp800-53r5-large.pdf (492 pages) | 492 | Adobe PDF Library 20 | Calibri 10 pt | a: embedded | yes | yes | Exact font reused; 0.3 s for open, edit, save and two renders. |
| invoice-generated.pdf | 1 | Chrome (Skia) | Helvetica 12 pt | b: Arimo | yes | yes | Skia's subset font has no usable character map, so fallback. Visually identical width. |
| flyer-designed-webfonts.pdf (Canva stand-in) | 1 | Chrome (Skia) | Poppins 15 pt | b: Arimo | yes | partly | Text is right but Poppins became Arimo: a visible style change. |
| scanned-page-generated.pdf | 1 | image only | none | — | — | — | No text at all. Needs OCR first (server tool, Phase 12). |
| wikipedia-ar-rabat.pdf (Arabic) | 4 | Chrome (Skia) | Geeza Pro 12 pt | c: Noto Naskh Arabic | yes | partly | Shaping and right-to-left order are correct. The chosen line was narrow, so text shrank to 6 pt. The new Arabic text **cannot be extracted** (copy, search, screen readers). |
| wikipedia-ar-en-mixed-pdf-article.pdf | 3 | Chrome (Skia) | Times-Roman 6.9 pt | b: Tinos | yes | yes | Longest line was a Latin URL in the footer, so mixed Arabic/English in one line was **not** tested. |
| arxiv-bert-two-column.pdf (two-column, private) | 16 | pdfTeX | NimbusRomNo9L-Medi 14.3 pt | b: Tinos | yes | partly | Bold title came back regular (no weight matching). Title was centred; new text starts at the old left edge. |
| un-resolution-ar-word.pdf (Arabic from Word, private) | 49 | Microsoft Word 2010 | Traditional Arabic 15.2 pt | c: Noto Naskh Arabic | yes | partly | Correct shaped Arabic. With the full line box, redaction removed **three neighbouring lines**; shrinking the box to its middle half fixed that, but one stray glyph of the old line stays. The file's own text extracts as garbled Arabic (broken ToUnicode from Word), so we could not show the user the right words to edit. |

Not covered: real Microsoft Word (Latin), Google Docs and Canva exports. Automating Word on this Mac failed, so Chrome-made files stand in for them. Three real exports from the owner would close this gap.

## Verdict: go, with limits

MuPDF.js can do the core operation. On all 8 files that have text, "remove this line's text and draw new text in its place" worked, and images and line art underneath were untouched. It is fast: 50 to 300 ms per edit in Node, including saving and two renders, even on a 492-page file. Arabic shaping and right-to-left order work when we shape with HarfBuzz ourselves.

The limits are about matching the original look and about Arabic, not about whether editing is possible:

1. **Reusing the original font works only for some producers.** It works for Adobe-made files (3 of 3). It fails for Chrome/Skia and pdfTeX subsets (5 of 5 fell back). Most real-world edits will use a fallback font, so the "font replaced" notice is required, not optional.
2. **Fallback must match weight and style.** Bold became regular. We need bold, italic and bold-italic fallbacks, plus a wider family map (geometric sans like Poppins or Montserrat should map to a geometric fallback, not Arimo).
3. **Alignment must be kept.** Centred and right-aligned lines need their alignment detected from the block, not just the first glyph's position.
4. **New Arabic text must stay extractable.** Shaped glyphs need a ToUnicode mapping or ActualText, otherwise copy, search and screen readers lose the edited text.
5. **Redact by glyph quads, not line boxes.** Line boxes catch tall glyphs from neighbouring lines (badly in Word Arabic). Use the union of each character's quad, slightly inset, and re-check that no character outside the selection disappeared.
6. **Detect unreadable source text.** Some files (Word Arabic here) have a broken ToUnicode, so the text we show for editing would be wrong. Detect this (for example, Arabic text that is mostly unjoined letters or presentation-form code points) and warn instead of silently editing.
7. **Copy buffers out of WASM memory.** A `Uint8Array` view into MuPDF's memory becomes invalid when MuPDF grows its heap ("detached ArrayBuffer"). `pdf-ops` must `.slice()` every buffer it returns.

## What Phase 2's `replaceText` operation needs

```ts
type ReplaceText = {
  type: 'replaceText';
  page: number;
  quads: Quad[];            // original glyph quads to redact (not a line bbox)
  text: string;             // new text, logical order
  dir: 'ltr' | 'rtl' | 'auto';
  align: 'start' | 'center' | 'end' | 'justify';
  font: {
    source: 'embedded' | 'fallback';
    family: string;         // original family name, for matching and the notice
    weight: number;         // 400, 700…
    italic: boolean;
  };
  size: number;
  color: [number, number, number];
  fit: 'shrink' | 'wrap' | 'overflow';
};
```

It also needs a fallback-font registry (Arimo, Tinos, Cousine and Noto Sans in regular, bold, italic and bold-italic, plus Noto Naskh Arabic and a geometric sans). It needs HarfBuzz shaping for every fallback font, a ToUnicode/ActualText writer for shaped text, and a "font replaced" flag returned to the UI.

## Next spike-sized questions (before or early in Phase 5)

- Mixed Arabic and English inside one line (bidi runs): not tested here.
- Editing a whole paragraph with re-wrapping, not just one line.
- The same code in a browser Web Worker: timing on a mid-range phone.
