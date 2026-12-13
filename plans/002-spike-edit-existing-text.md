# Plan 002: We know whether MuPDF.js can edit existing text in real PDFs, including Arabic

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`.
>
> **Drift check (run first)**: `git diff --stat 2ab3826..HEAD -- spikes/edit-text corpus`
> Expected: only `corpus/README.md` from plan 001. Anything inside `spikes/edit-text` means a spike was started: STOP and report.

## Status

- **Priority**: P1
- **Effort**: M (about 2 days)
- **Risk**: LOW (throwaway code), but the result is HIGH impact
- **Depends on**: plans/001-monorepo-scaffold.md (soft, see Step 1)
- **Category**: direction (technical spike)
- **Planned at**: commit `2ab3826`, 2026-12-13

## Why this matters

OpenPDFEditor's main tool is Edit PDF, and the hardest part is changing text that is already in the PDF. PDFs store text as positioned glyphs in subset fonts, so the only way to "edit" it is: extract the text with style, redact (remove) the old glyphs in that box, and draw new text with a matching font. If MuPDF.js cannot do this well on real files, the editor design and the operation schema must change. Two days now saves weeks later.

## Current state

- No PDF code exists yet. The engine will be the `mupdf` npm package (MuPDF.js, WebAssembly), AGPL-licensed.
- Relevant MuPDF.js APIs (confirm against the installed version's typings before using):
  - `mupdf.Document.openDocument(bytes, "application/pdf")`, `doc.loadPage(i)`
  - `page.toStructuredText("preserve-spans").asJSON()` gives blocks → lines with bbox, font name, size, colour, text
  - Redaction: create a `Redact` annotation over a rect, then `page.applyRedactions(...)`; check the options that keep images and line art.
  - Adding text: see `examples/tasks/page-insert-text.ts` in the mupdf.js GitHub repo and the docs at https://mupdfjs.readthedocs.io for the current way to add a font and write text into the page content.
  - Rendering: `page.toPixmap(matrix, colorspace)` then `.asPNG()`.
- Fallback fonts to try: Liberation Sans/Serif/Mono (metric-compatible with Arial/Times/Courier) and Noto Sans, Noto Naskh Arabic.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Install | `pnpm install` | exit 0 |
| Run spike | `pnpm --filter spike-edit-text start` | writes `spikes/edit-text/out/<file>/before.png` and `after.png` per corpus file |
| Typecheck | `pnpm --filter spike-edit-text typecheck` | exit 0 |

## Scope

**In scope**:
- `spikes/edit-text/**` (create: `package.json` named `spike-edit-text`, `src/run.ts`, `fonts/`, `out/` git-ignored, `RESULTS.md`)
- `corpus/public/*.pdf` and rows in `corpus/README.md` for files that are safe to publish
- `corpus/private/*.pdf` for anything personal (git-ignored, never committed)

**Out of scope**:
- `packages/pdf-ops`: do not put spike code there. Phase 2 writes it properly using what this spike learns.
- Any UI. This is a Node script only.

## Git workflow

- Branch: `plan/002-spike-edit-text`
- Commit the script, `RESULTS.md`, and public corpus files. Never commit `out/` or `corpus/private/`.
- Do NOT push unless the owner asked.

## Steps

### Step 1: Spike package

Create `spikes/edit-text` as a workspace package (or standalone with its own `package.json` if plan 001 is not done). Add `mupdf` (latest) and `tsx`. Script `start` = `tsx src/run.ts`. Add `spikes/edit-text/out/` to `.gitignore`.

**Verify**: `node -e "import('mupdf').then(m=>console.log(typeof m.Document))"` run inside the package → prints `function`.

### Step 2: Collect 10 PDFs

One of each: Word export, Google Docs export, Canva flyer, invoice, fillable form, scanned page, two-column paper, Arabic-only document, mixed Arabic/English, a 100+ page file. Prefer files you made yourself or that are openly licensed. Record each in `corpus/README.md`.

**Verify**: `ls corpus/public corpus/private | grep -c '\.pdf$'` → 10.

### Step 3: Extract and pick a target line

In `src/run.ts`, for each file: open page 1 (or the first page with text), get structured text JSON, pick the longest line, log its text, bbox, font name, size and colour to `out/<file>/line.json`.

**Verify**: each `out/*/line.json` exists; the scanned page reports "no text".

### Step 4: Redact and redraw

For each picked line: redact its bbox (keeping images and graphics), then draw replacement text "Edited by OpenPDFEditor 123" (and for Arabic files "تم التعديل بواسطة المحرر") at the same baseline and size. Try in order: (a) the embedded font if it has every needed glyph, (b) a Liberation font matched by name (Arial/Helvetica → Liberation Sans, Times → Liberation Serif, Courier → Liberation Mono), (c) Noto (Noto Naskh Arabic for Arabic). Shrink the font size until the text fits the original width. Save the PDF and render before/after PNGs at 2x.

**Verify**: `ls spikes/edit-text/out/*/after.png | wc -l` → 9 (the scanned page is skipped).

### Step 5: Write RESULTS.md

A table: File, Font found, Path used (a/b/c), Old text gone? (yes/no), New text looks right? (yes/partly/no), Notes. Then a verdict paragraph: go / go with limits / no-go, the limits, and what Phase 2's `replaceText` op needs (fields such as font fallback, fit mode).

**Verify**: `grep -c '^|' spikes/edit-text/RESULTS.md` → at least 12 (header, divider, 10 rows).

## Test plan

No automated tests: this is a spike. The before/after PNGs and RESULTS.md are the evidence. Open each pair and judge by eye; note anything off in Notes.

## Done criteria

- [ ] `spikes/edit-text/RESULTS.md` has 10 rows and a verdict paragraph
- [ ] Both Arabic files have a row with a clear result
- [ ] `git status` shows no files from `out/` or `corpus/private/` staged
- [ ] `plans/README.md` row 002 set to DONE

## STOP conditions

- The installed `mupdf` package has no way to add text to a page (no insert-text example or API): STOP and report with the version number.
- Redaction removes images or backgrounds under the text on more than 3 of the files: write it in RESULTS.md, then STOP; this changes the approach.
- Arabic text renders unshaped (separate letters) with every font tried: write it in RESULTS.md as a no-go for Arabic and STOP.

## Maintenance notes

- This code is throwaway. Phase 2 rewrites the working parts inside `packages/pdf-ops` with tests.
- Keep the 10 corpus files: they become the first snapshot-test set.
