# OpenPDFEditor: phased implementation plan

Written 2026-12-13. This is a hobby project built over many sessions, so the plan is cut into phases that each end in something you can open and use. Finish a phase before starting the next unless the dependency notes say otherwise.

Detailed, step-by-step task plans for the current phase live in [`/plans`](../plans/README.md). This file is the map; `/plans` holds the turn-by-turn directions.

## Decisions already made

These are settled. Change them only on purpose, and write down why in "Decision log" at the bottom.

| Topic | Decision |
|---|---|
| Price and accounts | Paid product. Free for a short window after launch, then paid plans. The site never promises "free". Accounts are needed to subscribe; trying a tool before paying needs no account. |
| Licence | Open source, AGPL-3.0 (required by MuPDF). The site links to the repo. |
| Language | TypeScript everywhere. No PHP, FastAPI, Rust or Spring. |
| Repo | One pnpm + Turborepo monorepo. |
| Web | Next.js (App Router). Landing, blog and tool pages server-rendered or static; each tool's UI is a client component. |
| API | NestJS with its default HTTP adapter (Express). No Fastify. |
| Jobs | Node workers on BullMQ + Redis, separate queues by weight (fast, convert, ocr). |
| Data | Postgres (Drizzle ORM), Cloudflare R2 for files, deleted after 1 hour. |
| PDF engine | `mupdf` npm package (MuPDF.js, WebAssembly), in `packages/pdf-ops`, shared by browser and workers. |
| Edit model | Edits are a JSON list of operations applied once on download. Same list runs in browser or worker. |
| UI | Tailwind + Radix primitives, Electric palette (blue `#1D5BFF`, orange `#FF6B3D`, white text on orange). |
| Design | Landing page = option F, editor = Editor board, logo = Pure Fold ([brand/](../brand/README.md)). |
| Languages | English is the main language. Also French, Spanish, Portuguese, Dutch and Arabic (right-to-left). All six at launch. |
| Testing | Every operation has an end-to-end test (Playwright, real browser, real PDF in, PDF out, output checked) plus unit/snapshot tests in `pdf-ops`. No operation is "done" without its E2E test. |
| Launch bar | Edit PDF (all iLovePDF edit operations) + 9 more tools, plus accounts and billing ready before the free window ends. |

References: [architecture doc](https://claude.ai/artifact/CAuhTSRUJqQ1vSZngQgHMM), [design canvas](https://claude.ai/artifact/4yUzKLat5RPznGd5bG2Uhy).

## Target repo layout

```
apps/
  web/        Next.js site + client-side tools
  api/        NestJS API (jobs, presigned URLs, rate limits, accounts, billing webhooks)
  worker/     BullMQ workers running LibreOffice, Ghostscript, OCRmyPDF
packages/
  pdf-ops/    edit-operation schema + apply() on top of mupdf, used by web and worker
  ui/         shared React components on the Electric palette
  config/     shared tsconfig, eslint, tailwind preset
corpus/       real-world test PDFs (public ones in git, private ones ignored)
spikes/       throwaway experiments, never imported by apps
brand/        logo files
docs/         this plan, decisions, notes
plans/        executable step-by-step task plans
```

## Phase overview

| # | Phase | Ends with | Rough size | Needs a server? |
|---|---|---|---|---|
| 0 | Foundations | Empty monorepo that builds, lints, tests in CI | 2 to 3 sessions | No |
| 1 | Spike: edit existing text | Go / no-go on MuPDF text editing, incl. Arabic | 2 days | No |
| 2 | pdf-ops core + corpus tests | Edit-op schema v1 and `apply()` with snapshot tests | 4 to 6 sessions | No |
| 3 | Viewer | Open any PDF, smooth scroll through 500 pages | 3 to 5 sessions | No |
| 4 | Edit PDF E1: Add mode | Add text, images, signatures, shapes, pages panel, undo, autosave | 8 to 12 sessions | No |
| 5 | Edit PDF E2: existing text | Change, move, delete existing text with font matching | 8 to 12 sessions | No |
| 6 | Edit PDF E3 + E4: images, forms, notes | Move/delete/replace images, fill forms, comments | 6 to 8 sessions | No |
| 7 | Page tools | Merge, split, organize, compress (light), protect/unlock, PDF to JPG, JPG to PDF, sign | 6 to 8 sessions | No |
| 8 | Server pipeline | API + queue + worker; Word to PDF works end to end | 6 to 8 sessions | Yes |
| 9 | Site, SEO, translations, accessibility | Landing F, one page per tool in 6 languages, Arabic RTL, WCAG 2.2 AA pass, PWA | 6 to 10 sessions | No |
| 10 | Accounts and billing | Sign-in, plans, checkout, usage limits, paywall switch | 6 to 8 sessions | Yes |
| 11 | Launch | Deployed, monitored, rate-limited, load-tested; free window on | 3 to 5 sessions | Yes |
| 12 | After launch | Turn on paid plans when the window ends; OCR, PDF to Word, strong compress, more tools | ongoing | Yes |

A "session" is an evening or weekend afternoon. Phases 0 to 7 and 9 need no backend at all, so a private preview can run on static hosting early. The public launch waits for Phase 10, because charging needs accounts and billing.

Dependencies: 1 needs 0 (a place for the spike). 2 needs 1 (the spike decides the text-edit approach). 3 and 2 can run side by side. 4 needs 2 and 3. 5 needs 4. 6 needs 5. 7 needs 2 and 3 only, so it can be done before or between editor phases when you want a break from the hard parts. 8 needs 2. 9 can start any time after 3. 10 needs 8 (it uses the API and Postgres). 11 needs 4 to 10.

---

## Phase 0: Foundations

**Goal:** a monorepo where every later piece has a home, and where `pnpm check` tells you if anything is broken.

Work:
- pnpm workspace + Turborepo with `apps/web`, `apps/api`, `apps/worker`, `packages/pdf-ops`, `packages/ui`, `packages/config` as empty but building packages.
- Strict TypeScript shared config, ESLint + Prettier, Vitest for unit tests.
- Root scripts: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm check` that runs all four.
- GitHub Actions running `pnpm check` on every push (when a remote exists).
- `LICENSE` (AGPL-3.0), `CONTRIBUTING.md` with the commands above.
- `corpus/` folder with a `README.md` listing what each PDF is and where it came from; `corpus/private/` git-ignored.
- `.nvmrc` pinning the Node LTS.
- Language setup in `apps/web` from day one (cheap now, painful later): `next-intl` with locale routes `/en`, `/fr`, `/es`, `/pt`, `/nl`, `/ar`; English as the default and the fallback for any missing string; one message file per language in `apps/web/messages/<locale>.json`; `<html lang dir>` set per locale (`dir="rtl"` for Arabic).
- Playwright set up in `apps/web/e2e/` with Chromium, Firefox and WebKit, plus a mobile viewport. Shared helpers: `uploadPdf(page, corpusFile)`, `download(page)` returning the saved PDF, and `inspectPdf(bytes)` (built on `pdf-ops`) that returns page count, text per page, images, annotations and form values, so tests check the real output file, not just the screen. `pnpm e2e` runs them; CI runs them on every push, Chromium on every push and all three browsers nightly.
- A lint rule or test that fails on hard-coded user-facing strings in JSX, and a check that every key in `en.json` exists in the other five files.

Done when:
- `pnpm install && pnpm check` exits 0 on a fresh clone.
- `apps/web` dev server shows a blank page with the Pure Fold favicon.
- `/en` and `/ar` both load; `/ar` has `dir="rtl"` on `<html>`.
- `pnpm e2e` runs one smoke test (open `/en`, see the title) and passes in CI.

Task plan: [`plans/001-monorepo-scaffold.md`](../plans/001-monorepo-scaffold.md).

## Phase 1: Spike, edit existing text

**Goal:** find out, on real files, whether MuPDF.js can change existing text well enough. This is the riskiest part of the product, so it goes first.

Work:
- Collect 10 real PDFs: a Word export, a Google Docs export, a Canva flyer, an invoice, a form, a scanned page, a two-column paper, an Arabic document, a mixed Arabic/English document, a large (100+ page) file.
- A Node script in `spikes/edit-text/` that for each file: extracts structured text, picks one line, redacts its box, redraws replacement text with (a) the embedded font if it has the glyphs, (b) a Liberation/Noto fallback otherwise, and renders before/after PNGs.
- A results table in `spikes/edit-text/RESULTS.md`: for each file, did the text change, does it look right, what failed.

Done when:
- `RESULTS.md` has a row per file and a one-paragraph verdict: go, go with limits (which), or no-go (what to try instead).
- The Arabic files have been tested and the result is written down, good or bad.

Task plan: [`plans/002-spike-edit-existing-text.md`](../plans/002-spike-edit-existing-text.md).

## Phase 2: pdf-ops core and the corpus test harness

**Goal:** the shared engine. Everything later calls `pdf-ops`; nothing else talks to MuPDF directly.

Work:
- Edit-operation schema v1 in `packages/pdf-ops/src/ops.ts` (Zod), with a version field: `addText`, `addImage`, `addPath` (shapes, freehand, signatures), `whiteout`, `highlight`, `replaceText`, `deleteText`, `moveText`, page ops (`insertBlank`, `delete`, `rotate`, `move`). Image and form ops can be added later without breaking v1.
- `apply(pdfBytes, ops) -> pdfBytes` running in Node and in a Web Worker.
- Font loader: Noto Sans, Noto Serif, Noto Naskh Arabic, Liberation family, loaded on demand.
- Snapshot harness: for each corpus PDF and each op fixture, render pages before/after and compare against stored PNGs with a pixel-diff threshold. Runs in CI.
- Grow the corpus toward 100 files over time; start with 20.

Done when:
- `pnpm --filter pdf-ops test` passes, including snapshot tests on at least 20 corpus files.
- The same op list produces identical output in Node and in a browser Web Worker (one test proves it).

## Rules for every UI phase (3 to 10)

- Every user-facing string goes through `next-intl` with an English message; no text in JSX.
- Use logical CSS (Tailwind `ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`) instead of left/right, so Arabic mirrors for free. Icons that point a direction (arrows, undo/redo) flip in RTL.
- Numbers, dates, file sizes and prices are formatted with `Intl` for the current locale.
- **End-to-end test per operation.** Each operation (every Add tool, every existing-text and image action, every page action, every tool page, sign-in, checkout) gets a Playwright test that: opens a real corpus PDF, performs the action the way a user would (mouse and keyboard), downloads the result, and checks the output PDF with `inspectPdf` (for example: the new text is on page 2 at about the right place; the old text is gone; page count is 4; the image moved). Add a visual check (rendered page vs stored PNG) where position or look matters.
- Each E2E test also runs once in `/ar` for operations with UI text, and once on the mobile viewport for touch flows.
- A coverage table in `apps/web/e2e/OPERATIONS.md` lists every operation and its test file; a CI check fails if an operation in the `pdf-ops` schema has no row.
- New English strings can ship before their translations; the fallback shows English, and Phase 9 fills the gaps.

## Phase 3: Viewer

**Goal:** open a PDF in the browser fast and scroll it smoothly.

Work:
- Drop zone and file picker on `/edit-pdf`; password prompt for encrypted files (never uploaded).
- MuPDF loaded in a Web Worker only on tool pages; WASM cached.
- Virtualized page list: render only visible pages, at device pixel ratio; thumbnails in a side panel.
- Zoom (fit width, fit page, percentages), keyboard page navigation.
- Hidden text layer over each page for selection and screen readers.

Done when:
- A 10 MB file shows its first page in under 1 s on a mid-range laptop.
- A 500-page file scrolls without jank (no long tasks over 50 ms while scrolling, checked in DevTools).

## Phase 4: Edit PDF E1, Add mode

**Goal:** everything that adds to the page, plus the editor basics. After this phase the tool is already useful.

Work:
- Editor shell from the Editor design board: top bar, tool rail, page panel, properties panel.
- Editor state is the op list. Undo/redo = moving through it. Autosave original + op list to IndexedDB; reopening the file offers to restore.
- Add text (font, size, colour, bold, italic, alignment, line spacing), add image (JPG, PNG, WebP, HEIC), freehand drawing, shapes (line, arrow, rectangle, ellipse), whiteout, highlight/underline/strikethrough on existing text, symbols (check, cross, dot).
- Sign: draw, type (handwriting fonts), upload (background removal), initials, date; saved signatures kept on the device.
- Overlay basics: select, multi-select, move, resize, rotate, z-order, align, copy/paste, arrow-key nudge, shortcuts, touch support.
- Page panel: reorder, rotate, delete, add blank page.
- Download applies the op list once through `pdf-ops`.

Done when:
- Every op above has a corpus snapshot test in `pdf-ops` and an E2E test in `apps/web/e2e/editor/` that adds it through the UI, downloads, and checks the output PDF. Undo/redo, autosave restore and keyboard-only flows have their own E2E tests.
- A full keyboard-only pass of adding text, moving it and downloading works.
- Reload mid-edit restores the draft.

## Phase 5: Edit PDF E2, existing text

**Goal:** click any existing text and change it. Built on what the Phase 1 spike learned.

Work:
- Group structured text into lines and blocks; click selects the sentence the user expects, including multi-column and tables.
- Edit in place with the original style; on save, `replaceText` redacts the area and redraws.
- Font matching: reuse embedded font when it has every glyph; otherwise match by name and width to Liberation/Noto and show a small "font replaced" notice.
- Shrink or wrap to fit the original box.
- Move and delete existing text.
- Arabic and mixed RTL/LTR text tested from the start; rotated pages and text inside form XObjects handled.
- Scanned pages detected; show "This page is an image. OCR is coming" until Phase 11.

Done when:
- All 10 spike files plus 20 more corpus files pass replace/move/delete snapshot tests.
- E2E tests for change, move and delete existing text, including one Arabic file and one two-column file.
- Arabic replacement renders correctly shaped text in at least 3 corpus files.

## Phase 6: Edit PDF E3 and E4, images, forms, notes

Work:
- List existing images with their transform; select, move, resize, rotate, delete, replace (content-stream filtering).
- Detect and fill form fields; optional flatten.
- Comments and sticky notes as standard PDF annotations.

Done when:
- Snapshot tests for each image op on 10 corpus files with images.
- E2E tests for move, resize, rotate, delete and replace image, fill and flatten a form, and add a comment.
- A filled form opens with values in Acrobat, Chrome and macOS Preview (manual check, noted in the PR).

## Phase 7: Page tools

**Goal:** the other launch tools, all in the browser, all through `pdf-ops`.

Tools: Merge, Split, Organize pages (reorder, delete, rotate), Compress (light: downsample images), Protect and Unlock, PDF to JPG, JPG to PDF, Sign (reuses the editor's signature flow on a simpler page). Watermark and page numbers if time allows.

Work:
- One shared "tool page" layout: drop zone, options, progress, download.
- Each tool is a thin UI over `pdf-ops` functions with their own tests.
- A size limit per tool above which the file would go to the server later (Phase 8); for now, show a clear message.

Done when:
- Each tool has unit tests in `pdf-ops` and E2E tests for each of its options (for example Split by range, by every page, by size), each checking the output PDF: page count, page order, rotation, encryption, image count, file size.

## Phase 8: Server pipeline

**Goal:** the first server tool, Word to PDF, with the full job pipeline that later tools reuse.

Work:
- `apps/api` (NestJS): `POST /jobs` (tool, options, Turnstile token) returns job id + presigned R2 upload URLs; `POST /jobs/:id/start`; `GET /jobs/:id/events` (SSE) with polling fallback; presigned download.
- Rate limits in Redis (for example 30 server jobs/hour/IP), file size and page caps, daily global budget switch.
- Postgres (Drizzle): `jobs` table with state machine queued → running → done/failed/expired.
- `apps/worker`: BullMQ queues `fast`, `convert`, `ocr`; Word to PDF via LibreOffice headless in a sandboxed container (no network, read-only root, non-root user, CPU/memory/time limits).
- Sweeper deleting inputs and outputs after 1 hour, plus an R2 lifecycle rule as backup.
- Large-file fallback: browser tools can send their op list to the `fast` queue, which runs the same `pdf-ops`.
- Docker Compose for local dev (Postgres, Redis, RustFS standing in for R2; the MinIO image is no longer on Docker Hub).

Done when:
- `docker compose up` then a Playwright test converts a `.docx` from the corpus to PDF end to end.
- E2E tests for each server tool option and for the large-file fallback of each browser tool.
- A worker crash mid-job returns the job to the queue (test with a killed process).
- Files are gone from storage after the sweeper runs (test with a shortened TTL).

## Phase 9: Site, SEO, i18n, accessibility

Work:
- Landing page from design option F; one static, SEO-ready page per tool (`/edit-pdf`, `/merge-pdf`, ...); blog scaffold.
- Metadata, Open Graph images, sitemap, structured data.
- Translations: complete French, Spanish, Portuguese, Dutch and Arabic message files (machine draft, then a native-speaker review of the landing page, pricing page and the editor's main labels for each language).
- Full RTL pass for Arabic: landing, tool pages, editor panels and toolbars mirrored; the PDF page itself is never mirrored.
- Per-language SEO: translated titles and descriptions, `hreflang` links between the six versions, `x-default` pointing to English, one sitemap with all locales.
- Language switcher in header and footer; the first visit picks the language from the browser, and the choice is remembered.
- Fonts that cover every language: Inter Tight / Open Sans for Latin scripts, plus an Arabic UI font (for example Noto Sans Arabic or IBM Plex Sans Arabic).
- WCAG 2.2 AA: axe checks in CI, keyboard pass and a screen-reader pass per tool, reduced motion.
- PWA: installable, browser tools work offline.
- "Your file never leaves your device" stated on every browser tool page; privacy page; link to source code (AGPL).
- No "free" wording anywhere in copy, metadata or structured data (no `price: 0` in schema.org offers).

Done when:
- Lighthouse on the landing page: LCP under 1.5 s on throttled 4G, accessibility 100.
- axe reports zero violations on every tool page in CI.
- The missing-keys check passes for all six languages.
- A Playwright screenshot test of the landing page and editor in `/ar` shows a mirrored layout.

## Phase 10: Accounts and billing

**Goal:** people can sign in and pay, and one setting switches the site from the free window to paid plans. This must be finished before launch, because the free window is short.

Work:
- Accounts: email magic link + Google, `users` and `sessions` tables in Postgres. (Built in the NestJS API instead of Auth.js, so the API, which checks plans, owns the session; see plans/011.) Drafts and saved files belong to the user (drafts are the same op list).
- Plans and limits in one config file (`packages/billing/src/plans.ts`): plan names, prices, monthly limits (for example files per day, max file size, server jobs per month). Keep prices out of code paths so they can change without a release.
- Checkout and subscriptions through a payment provider, with a webhook in `apps/api` that updates the user's plan. Prefer a merchant of record (Paddle or Lemon Squeezy) so sales tax and VAT are handled for you; Stripe is the alternative if you handle tax yourself. Decided 2026-12-14: Paddle.
- Entitlement check in one place: browser tools ask "can this user download?" before applying the op list; server jobs check the same rule in the API.
- `PAYWALL_MODE` setting with three values: `off` (free window, everything open), `soft` (banner with the end date), `on` (limits enforced). Switching needs no deploy.
- Pricing page and account page (plan, invoices, cancel). Use "[YOUR PRICE]" placeholders in designs until prices are decided.
- Grandfather or discount early users from the free window (optional, decide before launch).

Done when:
- A test user can sign in, subscribe in the provider's test mode, see the plan change, and cancel.
- With `PAYWALL_MODE=on`, a signed-out user hits the paywall on download; with `off`, they do not (Playwright tests for both).
- The webhook handler rejects unsigned or replayed events (unit test).
- E2E tests for sign in, subscribe, upgrade, cancel, and each limit (file size, files per day), against the provider's test mode.

## Phase 11: Launch

Status 2026-12-14: everything that needs no account is done (plan 012, `deploy/`, `loadtest/`, `docs/LAUNCH.md`, `docs/RUNBOOK.md`). Going live waits on the domain, Cloudflare, Hetzner, Sentry, SMTP and Paddle steps in `docs/LAUNCH.md`.

Work:
- Hosting: web on Cloudflare; API, Postgres, Redis and workers on Hetzner (or OVH) with Docker; backups.
- Cloudflare WAF and Turnstile, Sentry for browser and server errors, basic Grafana dashboard (queue length, job times, failures).
- Load test the API and the convert queue.
- Decide the open questions: browser size limit before server fallback, worker hosting region.

Done when:
- Edit PDF + 9 tools live on the domain, with error tracking and alerts.
- A 1-page runbook in `docs/` for "the queue is stuck" and "costs are spiking".

## Phase 12: After launch (pick by what users ask for)

- End the free window: set `PAYWALL_MODE` to `soft`, announce the date, then `on`.
- OCR (OCRmyPDF + Tesseract), PDF to Word (pdf2docx), strong compression and PDF/A (Ghostscript), HTML to PDF (Chromium), repair (qpdf).
- Excel and PowerPoint to PDF.
- Certificate-based digital signatures (PAdES).
- Kubernetes + KEDA only if one machine of workers is no longer enough.

---

## Open questions about languages

- Portuguese: Brazilian (`pt-BR`, bigger audience) or European (`pt-PT`). Recommendation: `pt-BR` first.
- Spanish: one neutral Spanish for Spain and Latin America to start.
- Prices shown in local currency per language, or one currency (EUR or USD) everywhere.

## Open questions about pricing

- Payment provider: merchant of record (Paddle, Lemon Squeezy) or Stripe.
- Plan shape: monthly subscription only, or also a day pass / pay per file.
- What stays usable without paying, if anything (for example view only, or 1 file a day).
- AGPL note: the code is public, so anyone may self-host it. People pay for the hosted service, not the code. If you ever want to close the source, MuPDF and Ghostscript need a commercial licence from Artifex.

## How to work on this between sessions

- Start each session by reading the current phase above and `plans/README.md`.
- One branch per task plan, merged into `main` when its done criteria pass.
- Keep `pnpm check` green on `main`.
- When a decision changes, add a line to the decision log below.

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-13 | Pure Fold chosen as the logo, name OpenPDFEditor | Simplest mark, reads at 16 px, matches landing option F |
| 2026-12-13 | Spike on existing-text editing before building the editor | Highest technical risk; the result shapes the op schema |
| 2026-12-13 | Paid product, short free window after launch; never advertise "free" | Server, storage and domain costs need to be covered |
| 2026-12-13 | Six languages at launch: English (main), French, Spanish, Portuguese, Dutch, Arabic | Owner request; i18n is wired in Phase 0 so no UI is built English-only |
| 2026-12-13 | E2E test (Playwright) for every operation, checking the downloaded PDF | Owner request; editing bugs only show up in the real output file |
| 2026-12-13 | NestJS API without Fastify (default adapter) | Owner wants NestJS as is, no extra framework underneath |
