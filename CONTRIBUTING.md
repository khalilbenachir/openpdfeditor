# Contributing to OpenPDFEditor

## Setup

Node 24 (see `.nvmrc`) and pnpm via Corepack:

```bash
nvm use
corepack enable
pnpm install
pnpm --filter web exec playwright install
```

## Commands

| Purpose   | Command          |
| --------- | ---------------- |
| Dev (all) | `pnpm dev`       |
| Build     | `pnpm build`     |
| Typecheck | `pnpm typecheck` |
| Lint      | `pnpm lint`      |
| Tests     | `pnpm test`      |
| All above | `pnpm check`     |
| E2E       | `pnpm e2e`       |

`pnpm check` and `pnpm e2e` must pass before merging into `main`.

## Layout

- `apps/web` — Next.js site and browser tools. Languages: en (main), fr, es, pt, nl, ar. All UI text lives in `apps/web/messages/<locale>.json`; lint fails on hard-coded text in JSX.
- `apps/api` — NestJS API (default Express adapter, no Fastify).
- `apps/worker` — background job workers (BullMQ from Phase 8).
- `packages/pdf-ops` — edit-operation schema and MuPDF code shared by web and worker.
- `packages/ui` — shared React components.
- `packages/config` — shared TypeScript, ESLint and Tailwind theme.

## Rules

- Every operation gets an end-to-end test in `apps/web/e2e/` that checks the downloaded PDF. Track it in `apps/web/e2e/OPERATIONS.md`.
- Use logical CSS (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`) so Arabic mirrors correctly.
- The plan lives in `docs/PLAN.md`; step-by-step task plans in `plans/`.

## Licence

AGPL-3.0. By contributing you agree your contribution is licensed under it.
