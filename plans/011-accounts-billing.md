# Plan 011: Accounts and billing (Phase 10)

Written and executed on 2026-12-14 on `main`, from commit `d9e196c`. Payment provider chosen by khalil the same day: **Paddle** (merchant of record, Paddle Billing).

## Goal

People can sign in and pay, and one setting switches the site from the open launch window to paid plans, without a deploy.

## What was built

- `packages/billing` (safe in the browser, shared by web and API): plans and limits (`plans.ts`: `guest`, `basic` = signed in without a subscription, `pro`), the paywall modes (`off`, `soft` with an end date, `on`), and the one entitlement rule `decide()` that both the tools and the API call. Prices are display strings ("[YOUR PRICE]" by default); what is charged is the Paddle price named in the environment.
- Database (`packages/jobs/src/server/accounts.ts`, migration `0001_accounts`): `users` (with the subscription as the last webhook said), `sessions` (SHA-256 of the cookie value), `login_tokens` (SHA-256, single use, 15 minutes), `usage` (per user or per guest IP hash, per UTC day), `settings` (paywall and plan overrides), `webhook_events` (replay guard), `saved_files`.
- Sign-in in the NestJS API (not Auth.js: the API checks plans, so it owns the session):
  - Email link: `POST /auth/email` sends a link to `/<locale>/signin/verify#token=…`; the page posts the token (a link scanner that fetches the URL uses nothing). Five emails per address and per IP per hour. Same answer whether or not the address has an account.
  - Google: OAuth code flow with PKCE, state in Redis and bound to a cookie; only verified Google emails; matched by Google id, then by email.
  - Session cookie `ope_session`: HttpOnly, SameSite=Lax, Secure in production, 30 days, pushed forward once a day. `COOKIE_DOMAIN` shares it with sibling subdomains.
  - Any request that changes something must come from a site origin (or the API itself): a cross-site check in `setup.ts`, since sibling subdomains count as same-site for cookies.
- Entitlements: `GET /account/entitlements`, `POST /account/use` (asked by the tools before they apply changes, counts one file), and the same rule inside `POST /jobs` (counts a file and a server job; a refusal is `402 {error: 'paywall', message: <reason>}`). While the paywall is off nothing is counted.
- Settings without a deploy: `pnpm --filter api settings show | paywall <mode> [--ends date] | plans <json|reset>`. Every API process reads them again within 15 s (`SETTINGS_CACHE_MS`).
- Billing (`apps/api/src/billing`): a `BillingProvider` interface with `PaddleProvider` (customers, transactions, cancel at period end, undo cancel, cancel now, customer portal) and `FakeProvider` for development and tests (a "Test checkout" page served by the API). Both deliver Paddle-format `subscription.*` events through the one webhook path: HMAC-SHA256 signature over `ts:body`, events older than 5 minutes refused, an event id seen before refused, and an older event never undoes a newer one.
- Saved files ("My files"): presigned upload to `users/<id>/<file>`, list with download links, delete; space per plan, unfinished uploads count and are swept after an hour. The bucket's lifecycle rule stays limited to `jobs/`.
- Account deletion: stops the subscription at once, deletes the saved files and the user.
- Web: `/signin`, `/signin/verify`, `/account` (plan, renew/end date, cancel, keep plan, invoices through Paddle's portal, usage, my files, delete account), `/pricing` (month/year switch, limits from the API, indexed, in the sitemap with an OG picture), `/checkout` (loads Paddle.js, which opens the transaction in `?_ptxn=`). Header shows Sign in or Account, and Pricing in the nav. A banner above the header while the paywall is `soft`. The paywall dialog opens its links in a new tab so files stay on the page. "Save to my files" after a tool or an editor download. Privacy page has an accounts and payments section. Six languages (machine drafts), nothing says "free".

## Verification

- `packages/billing/src/entitlement.test.ts`: the rule for each plan and mode, override merging, the `next` path check.
- `apps/api/src/billing/paddle-events.test.ts`: signature (right, wrong secret, changed body, stale, future, rotated secrets), event parsing.
- `apps/api/test/accounts.e2e.test.ts` (INTEGRATION=1, real Postgres, Redis, storage; 19 tests): email sign-in once only, letter case, rate limit, cross-site refusal, early-user flag; paywall off/soft/on for guests and basic, overrides, server job refused; subscribe, cancel, resume, end; webhook unsigned/wrong/stale/replayed/out of order; saved files and space; account deletion.
- `apps/web/e2e/account/account.spec.ts` (E2E_ACCOUNTS=1; 11 tests): sign in and out, used link, Arabic; paywall off (guest downloads), on (guest asked to sign in, in a tool and the editor), soft (banner with date); basic daily and size limits; subscribe through the test checkout, Pro lifts the limit, save to my files, cancel and keep; pricing sends signed-out people to sign in; save from the editor; delete the account.
- axe on the new pages in English and Arabic; SEO checks on `/pricing`.

## Before the paywall goes on (khalil)

1. Paddle: make the sandbox account, a product "Pro" with a monthly and a yearly price, a client-side token, an API key, and a webhook destination for `subscription.*` events at `https://<api>/billing/webhook`. Set the default payment link to `https://<site>/en/checkout` and approve the domain.
2. Set `BILLING_PROVIDER=paddle`, `PADDLE_ENV`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `BILLING_PRICE_PRO_MONTH`, `BILLING_PRICE_PRO_YEAR` on the API, and `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`, `NEXT_PUBLIC_PADDLE_ENV` on the web app.
3. Email: `SMTP_URL` and `MAIL_FROM` (any SMTP service; without it links only go to the log). Google: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, redirect URI `https://<api>/auth/google/callback`.
4. Decide prices and limits, then `pnpm --filter api settings plans '{...}'`. The placeholders are: basic 2 files a day, 10 MB, 2 server jobs a month, 100 MB saved; Pro unlimited files, 200 MB, 500 server jobs, 5 GB saved.
5. Decide what early users get. Every account made while the paywall is not `on` has `early_user = true`; nothing uses it yet.

## Known limits

- The browser tools run on the device, so their check can be skipped by someone who edits the page; server jobs are checked on the server. When the API cannot be reached, the tools let the download through (offline use).
- Counting is not atomic across two tabs at the same moment: a person can go one or two files over a daily limit.
- The Paddle provider is tested against its documented API shapes, not against a live sandbox (no keys yet). Run the E2E test "subscribes, cancels" by hand once against the sandbox.
- Editor drafts stay in the browser; only finished files can be saved to the account.
- Paddle's checkout handles taxes, receipts and refunds; our pages do not list invoices themselves, they open Paddle's customer portal.
