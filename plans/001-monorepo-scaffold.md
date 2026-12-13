# Plan 001: The OpenPDFEditor monorepo builds, lints, typechecks and tests with one command

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`.
>
> **Drift check (run first)**: `git diff --stat 2ab3826..HEAD -- package.json pnpm-workspace.yaml turbo.json apps packages`
> Expected: no output. If anything is listed, someone started the scaffold already: STOP and report.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: none
- **Category**: dx
- **Planned at**: commit `2ab3826`, 2026-12-13

## Why this matters

OpenPDFEditor is an open-source browser PDF editor written in TypeScript everywhere. Every later piece (web app, API, workers, the shared PDF engine) needs a home and a single green/red signal. Without one command that checks everything, a hobby project built across many evenings slowly breaks without anyone noticing.

## Current state

- The repo root holds only `README.md`, `.gitignore`, `brand/` (SVG logo files), `docs/PLAN.md` and `plans/`.
- No `package.json` exists yet. No code exists yet.
- Decided stack (do not change): pnpm workspaces + Turborepo; Next.js App Router for `apps/web`; NestJS with its default adapter for `apps/api` (do not add Fastify); plain Node + BullMQ for `apps/worker`; `packages/pdf-ops` (will wrap the `mupdf` npm package); `packages/ui` (React components); `packages/config` (shared tsconfig/eslint/tailwind preset). Licence AGPL-3.0.
- Brand colours for the Tailwind preset: blue `#1D5BFF`, orange `#FF6B3D`, ink `#0E0F12`, paper `#F7F6F3`.

## Commands you will need

| Purpose   | Command            | Expected on success |
|-----------|--------------------|---------------------|
| Install   | `pnpm install`     | exit 0              |
| Build     | `pnpm build`       | exit 0              |
| Typecheck | `pnpm typecheck`   | exit 0, no errors   |
| Lint      | `pnpm lint`        | exit 0              |
| Tests     | `pnpm test`        | exit 0              |
| All       | `pnpm check`       | exit 0              |
| E2E       | `pnpm e2e`         | exit 0              |

## Suggested executor toolkit

- `vercel-react-best-practices` skill when setting up `apps/web`.
- Use the current stable versions of each tool (check `npm view <pkg> version`); do not copy versions from memory.

## Scope

**In scope** (create):
- `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.nvmrc`, `.npmrc` (if needed), `LICENSE`, `CONTRIBUTING.md`
- `apps/web/**`, `apps/api/**`, `apps/worker/**`
- `packages/pdf-ops/**`, `packages/ui/**`, `packages/config/**`
- `corpus/README.md`
- `.github/workflows/ci.yml`

**Out of scope** (do NOT touch):
- `brand/` except copying `brand/favicon.svg` into `apps/web/app/icon.svg`.
- `docs/PLAN.md` and other plans.
- Any real feature code. Every package exports at most one placeholder function with one test.
- Installing `mupdf` (that happens in plan 002 / Phase 2).

## Git workflow

- Branch: `plan/001-monorepo-scaffold`
- Small commits, plain imperative messages (e.g. `Add Turborepo pipeline`).
- Do NOT push or open a PR unless the owner asked.

## Steps

### Step 1: Root workspace

Create `package.json` (`"private": true`, `"packageManager": "pnpm@<current>"`, `"engines": {"node": ">=22"}`), `pnpm-workspace.yaml` listing `apps/*`, `packages/*`, `spikes/*`, `.nvmrc` with the current Node LTS major, and `turbo.json` with tasks `build` (outputs `dist/**`, `.next/**` excluding `.next/cache/**`), `lint`, `typecheck`, `test`. Root scripts: `build`, `lint`, `typecheck`, `test` each as `turbo run <task>`, and `check` as `turbo run lint typecheck test build`.

**Verify**: `pnpm install` → exit 0.

### Step 2: Shared config package

`packages/config` exports `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `moduleResolution: "Bundler"`, target ES2022), an ESLint flat config, and a Tailwind preset with the four brand colours above as `brand.blue`, `brand.orange`, `brand.ink`, `brand.paper`.

**Verify**: `pnpm --filter @ope/config lint` → exit 0 (or "no lint task" if none is defined for config).

### Step 3: Library packages

`packages/pdf-ops` and `packages/ui`, named `@ope/pdf-ops` and `@ope/ui`, each with `src/index.ts`, a Vitest test, `build` via `tsc`, `typecheck`, `lint`, `test` scripts. `pdf-ops` exports `export const OPS_SCHEMA_VERSION = 0;` and its test asserts it. `ui` exports a `Button` React component with a test that it renders its label.

**Verify**: `pnpm --filter @ope/pdf-ops test && pnpm --filter @ope/ui test` → both pass.

### Step 4: Apps

- `apps/web`: Next.js App Router, TypeScript, Tailwind using the config preset. Add `next-intl` with locales `en` (default and fallback), `fr`, `es`, `pt`, `nl`, `ar`, routed as `app/[locale]/page.tsx`. Messages in `apps/web/messages/<locale>.json`; for now each file has one key, `home.title`, set to "OpenPDFEditor" (brand name is not translated). The page renders `home.title` and imports `OPS_SCHEMA_VERSION` from `@ope/pdf-ops` (proves the workspace link). Root layout sets `<html lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>`. `/` redirects to the browser's language or `/en`. Copy `brand/favicon.svg` to `apps/web/app/icon.svg`.
- `apps/web/scripts/check-messages.ts` plus a Vitest test: fails if any key in `en.json` is missing from another locale file.
- `apps/api`: NestJS with its default adapter (no `@nestjs/platform-fastify`), one `GET /health` returning `{ "ok": true }`, with an e2e test.
- `apps/worker`: Node TypeScript entry that logs "worker ready" and exits; one Vitest test. No BullMQ yet.

**Verify**: `pnpm build` → exit 0 for all five packages.

### Step 4b: End-to-end test setup

Add Playwright to `apps/web` (`apps/web/playwright.config.ts`, tests in `apps/web/e2e/`), projects for Chromium, Firefox, WebKit and a mobile viewport (Pixel 7). Root script `e2e` = `turbo run e2e`; `apps/web` script `e2e` = `playwright test --trace off`. Write `e2e/smoke.spec.ts`: visit `/en`, expect heading "OpenPDFEditor"; visit `/ar`, expect `html[dir=rtl]`. Create `e2e/helpers/` with stubs `uploadPdf`, `download`, `inspectPdf` (each throws "not implemented yet" with a TODO naming Phase 2/3) and `e2e/OPERATIONS.md` with the table header Operation | Test file | Status.

**Verify**: `pnpm e2e` → 1 test file passes on all projects.

### Step 5: Repo files and CI

- `LICENSE`: full AGPL-3.0 text from https://www.gnu.org/licenses/agpl-3.0.txt.
- `CONTRIBUTING.md`: the command table above.
- `corpus/README.md`: a table with columns File, Source, Licence/permission, What it tests. Empty rows for now. Note that `corpus/private/` is git-ignored.
- `.github/workflows/ci.yml`: on push and pull_request, set up pnpm + Node from `.nvmrc`, `pnpm install --frozen-lockfile`, `pnpm check`, then `pnpm exec playwright install --with-deps chromium` and `pnpm e2e -- --project=chromium`. A second scheduled job runs all Playwright projects nightly.

**Verify**: `pnpm check` → exit 0.

## Test plan

- One placeholder test per package (5 total), all passing.
- `apps/api` e2e test hits `GET /health`.

## Done criteria

- [ ] `pnpm install && pnpm check` exits 0
- [ ] `pnpm --filter web dev` serves http://localhost:3000/en showing "OpenPDFEditor" with the Pure Fold favicon
- [ ] `curl -s http://localhost:3000/ar | grep -c 'dir="rtl"'` → 1 or more
- [ ] The message-keys test passes for all six locales
- [ ] `pnpm e2e` exits 0
- [ ] `git status` shows only in-scope paths added
- [ ] `plans/README.md` row 001 set to DONE

## STOP conditions

- Next.js or NestJS scaffolding tools try to create their own nested git repo or lockfile: remove that, and if it keeps happening, STOP and report.
- A tool requires a paid licence or an account to install.
- `pnpm check` fails on generated code you did not write and cannot fix within its own package.

## Maintenance notes

- Package names use the `@ope/` scope; keep it for new packages.
- When `mupdf` is added to `pdf-ops`, its WASM must not be bundled into the landing page; only tool pages import it (check bundle size in Phase 3).
