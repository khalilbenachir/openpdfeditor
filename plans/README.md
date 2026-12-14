# Implementation Plans

Written with the improve skill on 2026-12-13, against commit `2ab3826`. The repo was empty apart from the README and brand files, so there was no audit: these are build plans for the first phases of [docs/PLAN.md](../docs/PLAN.md). New plans get the next number when a phase starts.

Each executor: read the plan fully before starting, honour its STOP conditions, and update your row when done.

## Execution order & status

| Plan | Title | Phase | Priority | Effort | Depends on | Status |
|------|-------|-------|----------|--------|------------|--------|
| 001  | Scaffold the pnpm + Turborepo monorepo | 0 | P1 | M | — | DONE (branch plan/001-monorepo-scaffold) |
| 002  | Spike: edit existing text in 10 real PDFs | 1 | P1 | M | 001 | DONE (verdict: go with limits, see spikes/edit-text/RESULTS.md) |
| 003  | pdf-ops core: schema v1, apply(), inspectPdf, fallback fonts | 2 | P1 | L | 002 | DONE (corpus grown to 31 files in 006) |
| 004  | PDF viewer on /edit-pdf (worker, virtualized pages, thumbnails, zoom, text layer) | 3 | P1 | L | 003 | DONE |
| 005  | Edit PDF, Add mode (editor shell, add tools, sign, pages, undo, autosave, download) | 4 | P1 | L | 004 | DONE |
| 006  | Edit PDF, existing text (blocks, change, move, delete, Arabic, font notice, scans) | 5 | P1 | L | 005 | DONE |
| 007  | Edit PDF, images, forms and notes (existing images, fill and flatten, sticky notes) | 6 | P1 | L | 006 | DONE |
| 008  | Page tools (merge, split, organize, compress, protect, unlock, PDF to JPG, JPG to PDF, sign) | 7 | P1 | L | 007 | DONE |
| 009  | Server pipeline (NestJS API, BullMQ workers, Word to PDF, large-file fallback, Docker Compose) | 8 | P1 | L | 008 | DONE |
| 010  | Site, SEO, i18n, accessibility (landing, tool pages, blog, metadata, OG images, sitemap, translations, RTL, axe, PWA) | 9 | P1 | L | 009 | DONE |
| 011  | Accounts and billing (email link + Google sign-in, plans, paywall switch, Paddle, saved files) | 10 | P1 | L | 009 | DONE (Paddle sandbox keys still to add) |
| 012  | Launch prep (production compose, Caddy, egress proxy, Sentry, metrics + Grafana alerts, backups, load tests, runbook) | 11 | P1 | L | 011 | DONE in code; going live waits on the owner's accounts (docs/LAUNCH.md) |

Status values: TODO | IN PROGRESS | DONE | BLOCKED (with one-line reason) | REJECTED (with one-line rationale)

## Dependency notes

- 002 needs 001 only for the workspace (`spikes/` is a workspace package so it can use the same TypeScript and Node setup). If 001 is stuck, 002 can run as a standalone folder with its own `package.json`.
- Phase 2 (pdf-ops core) should not be planned until 002's `RESULTS.md` verdict exists, because the verdict decides how `replaceText` works.

## Findings considered and rejected

- Separate repos per app: rejected; the shared `pdf-ops` engine is the reason for a monorepo.
- PDF.js + pdf-lib instead of MuPDF: rejected in the architecture doc; pdf-lib cannot redact, and two engines disagree on rendering.

## Notes from execution

- 001: library packages (`@ope/pdf-ops`, `@ope/ui`) are just-in-time packages (TypeScript source, compiled by Next/Vitest), so they have no `build` step. Node 24 is pinned (Vitest 5 needs 22+). TypeScript is held at 6.0.x because typescript-eslint and eslint-config-next support `<6.1`. TypeScript 6 no longer loads `@types/*` automatically, so Node packages set `"types": ["node"]`. `web#typecheck` runs after `web#build` to avoid a race on `.next/types`.
- 003: `@ope/pdf-ops` has three entries. `@ope/pdf-ops/schema` has no MuPDF and is safe in server components; `@ope/pdf-ops` (apply, inspect, render) loads MuPDF WASM and must run in a Web Worker or Node; `@ope/pdf-ops/node` adds the disk font loader. Importing the main entry from a Next server component breaks `next build` (the WASM file is not found), so the viewer (Phase 3) must load it only in a worker. Right-to-left glyphs are written in logical order (rightmost first) so extraction and search read Arabic correctly; ActualText alone was ignored by MuPDF's extractor.
- 004: tests that look for a page must scope to `getByTestId('page-list')`, because thumbnails also carry `data-page`. Next's route announcer is also `role=alert`, so check error text with `getByText`. When writing regexes with non-ASCII ranges, keep them as `\u` escapes; literal characters trip ESLint's no-irregular-whitespace.
- 005: in E2E tests, scroll a point into view before clicking it (`at()` in `e2e/editor/helpers.ts`), because the lower half of a page is off screen at fit width. WebKit moves focus to buttons with Option+Tab, not Tab. The phone properties sheet must not cover the tool rail.
- 006: MuPDF's own blocks split justified paragraphs line by line, so `pageText` (packages/pdf-ops/src/blocks.ts) flattens all lines and re-groups them by size, bold, overlap, line gap and first-line indent. Use the `inhibit-spaces` option, or Chrome's Arabic text gets spaces inside words. Right-to-left lines are ordered by glyph clusters (same origin), not by MuPDF's word order. When one change deletes text and another moves or replaces text on the same page, run the deletions first, or the moved text can extract with a space inside a word. Known limits: brackets and numbers in Arabic lines can read in the wrong order, and first-line indents are lost when a paragraph re-wraps.
- 012: the worker containers need `init: true`. LibreOffice leaves helper processes (gpgconf, soffice) that Node as PID 1 never reaps; under load the zombies filled `pids_limit` and conversions failed with "Cannot fork". `@ope/billing` must be built before the API in Docker (Phase 10's image build was broken). Storage clients pass agents with `proxyEnv` because the AWS SDK makes its own agents, which ignore `NODE_USE_ENV_PROXY`. Keep `SentryGlobalFilter` as `useClass` (a factory skips its adapter injection and every HTTP error becomes a 500 in tests). The web app builds as standalone only when `NEXT_OUTPUT=standalone` (the Docker image), so `next start` stays quiet for tests.
