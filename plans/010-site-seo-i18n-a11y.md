# Plan 010: Site, SEO, i18n, accessibility (Phase 9)

Written and executed on 2026-12-14 on `main`, from commit `4c2f7cf`.

## Goal

The public site around the tools: landing page from design option F, one SEO-ready page per tool, a blog scaffold, metadata and structured data, complete translations with a full Arabic right-to-left pass, WCAG 2.2 AA, and an installable app whose browser tools work offline.

## What was built

- Site shell (`apps/web/src/site/`): `SiteHeader` (skip link, logo, nav, language switcher, "Edit a PDF"), `SiteFooter` (every tool, blog, privacy, source code, licence, language switcher), `LanguageSwitcher` (a `<details>` menu of plain links; closes on Escape or outside click), `Logo` (Pure Fold mark, wordmark always left to right), `ToolIcon` (outline + one blue or orange accent, the landing's icon style).
- Landing page `/[locale]` from option F: hero with upload box (`HeroDrop`: a PDF dropped or picked opens straight in Edit PDF through an in-memory hand-off, `site/handoff.ts`), tool grid with one-line descriptions, features, "Private and open" stats, FAQ (native `<details>`), orange call to action, footer.
- Tool pages: `site/toolRoute.tsx` gives every tool the header, the tool, `ToolSeo` (intro, the privacy claim, three how-to steps, two questions, four related tools) and the footer. `EditPdfApp` takes the same chrome and hides it once a file is open. `ToolApp` no longer renders `<main>`; the page does.
- Blog: Markdown files in `apps/web/content/blog/<locale>/<slug>.md` (front matter: title, description, date), rendered with `marked` at build time. `/blog` lists the language's posts, or the English ones with a note. One English post.
- `/privacy`: what runs on the device, drafts in the browser, server files deleted within an hour, the salted IP hash, the language cookie, link to the source.
- SEO: `site/seo.ts` `pageMetadata()` (title, description, canonical, `hreflang` for the six languages plus `x-default` → English, Open Graph, Twitter card). `sitemap.xml` (every page × language, with alternates), `robots.txt`. JSON-LD: Organization, WebSite, WebApplication, FAQPage on the home page; WebApplication, BreadcrumbList, HowTo, FAQPage on tool pages; BlogPosting on posts. No `offers`, no `price`, no "free". `NEXT_PUBLIC_SITE_URL` sets the domain (default `https://openpdfeditor.com`).
- Open Graph pictures: `/og/<locale>/<page>.png`, 1200×630, made at build time with `next/og` (Inter Tight, IBM Plex Sans Arabic). The renderer has no bidi or Arabic shaping metrics, so Arabic pictures lay the title out word by word right to left and leave out the subtitle.
- i18n: new namespaces `site`, `home`, `seo`, `blog`, `privacyPage` in all six languages (machine draft). Step texts reuse each language's real button labels. The locale cookie lasts a year; `/` uses it, then the browser's languages. A unit test fails on "free" wording in any language.
- Fonts: Inter Tight, Open Sans and Noto Sans Arabic, self-hosted through Fontsource (one file per script, loaded by `unicode-range`). Arabic pages use the Arabic font first and drop negative letter spacing.
- RTL: the site uses logical properties; the editor's page wrapper is `dir="ltr"`, so the PDF page is never mirrored.
- Accessibility: one focus ring for all controls, skip link, landmarks, `prefers-reduced-motion` stops animations. `brand-orange-strong` (#CC4410, 4.8:1) replaces #FF6B3D behind white text (2.8:1 fails AA); #FF6B3D stays for icons and decoration. Small checkboxes are 20 px with room around them (target size).
- PWA: `manifest.webmanifest` (standalone, 192/512/maskable icons, apple icon), service worker at `/sw.js` (route handler listing this build's `_next/static` files). It precaches the scripts and the WASM (about 13 MB, skipped when Save-Data is on), keeps the language's home and tool pages, serves navigations network-first, and keeps the PDF fonts the first time the editor uses them. Cached script responses are returned as fresh `Response`s so Turbopack workers keep their `#params=` bootstrap.

## Verification

- `e2e/site/a11y.spec.ts`: axe (WCAG 2.0/2.1/2.2 A and AA) on all 14 pages in English and Arabic, the editor with a form open, and a page tool with a file: zero violations. Form fields drawn over the PDF are checked without the target-size rule (their size comes from the file).
- `e2e/site/seo.spec.ts`: title, description, canonical, 7 `hreflang` links, OG image on every French page; JSON-LD parses and has no price or "free"; sitemap has every page in every language; OG pictures exist; privacy claim on tool pages.
- `e2e/site/i18n.spec.ts`: switcher keeps the page and is remembered on `/`; first visit follows the browser; a PDF picked on the home page opens in the editor; skip link.
- `e2e/site/rtl.spec.ts`: `/ar` landing and editor mirrored (logo and tool rail on the right), PDF page `direction: ltr` and not transformed; screenshots attached to the report.
- `e2e/site/offline.spec.ts`: after one visit, offline, a never-opened tool page loads and Merge runs; manifest is installable.
- `src/i18n/messages.test.ts`: missing keys in the five translations, and no "free" wording.
- Full suite here (Chromium + Pixel 7, local Chrome): 296 passed, 22 skipped. Firefox and WebKit still need a run on the Mac.
- Lighthouse 13 on `/en` (local production server, default mobile throttling): LCP 0.9 s, performance 96, accessibility 100, best practices 100, SEO 100. Desktop: 100 everywhere. `/ar`: LCP 0.9 s, accessibility 100.

## Known limits

- Translations are machine drafts: a native speaker should review the landing page, the pricing page (Phase 10) and the editor's main labels for each language.
- Tool icons are drawn in the landing's style; six of them (Split, PDF to JPG, JPG to PDF, Protect, Unlock and the reused Convert) are new and could be redone with ChatGPT like the others.
- Lighthouse ran against a local server; repeat it on the production host and CDN in Phase 11.
- Only one blog post, in English. Terms and contact pages are not written yet, so the footer does not link them.
