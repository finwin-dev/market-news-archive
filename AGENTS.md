# AGENTS.md — Market News Archive (`market-news-site`)

This document is the authoritative engineering guide for AI coding agents working on `market-news-site` (deployed to GitHub Pages from `finwin-dev/market-news-archive`).

## 0. Safety & Boundaries (Common 3 Guards)

- Do not read, scan, modify, or commit `.secrets` / `.secrets/` or `OmniWealthBackup` (`.secrets` / `OmniWealthBackup` 禁止).
- Never print, log, echo, expose, or commit API keys, tokens, credentials, or `.env*` / `.secrets` contents (シークレット出力禁止).
- Do not access, read, or modify files outside this repository root unless explicitly instructed by the user (越境禁止).

## 1. Architecture Overview

- **Hosting**: Static GitHub Pages (zero build step, zero external CDN dependencies).
- **Frontend**: Native ES Modules under `js/`, loaded via `<script type="module" src="js/main.js"></script>`.
- **Data Pipeline**: A 5-file Google Apps Script project (`market-news-archive-sync`: `Config.gs`, `Main.gs`, `GitHubGitApi.gs`, `DriveCollector.gs`, `MarkdownConverter.gs`) syncs **data only** (`posts/index.json`, `posts/YYYY-MM.json`, and the lightweight list index `data/index.json`) from Google Drive to GitHub via the Git Data API (atomic commits). `data/market_regime_daily.json` is NOT written by this sync (GAS treats it as a protected path and never deletes it); it is produced outside this repo.
- **Load strategy**: `fetchArticlesData()` loads `data/index.json` first (metadata only, no bodies) for an instant list; full bodies (`html`, `plainText`, `summary`) are fetched lazily per month from `posts/YYYY-MM.json` (`ensureMonthChunkLoaded()` / `ensureAllMonthChunksLoaded()`), which keeps body search, the ticker bar and trend tags working for not-yet-loaded months. Fallbacks: `posts/index.json` + monthly chunks, then legacy `posts/articles.json`. Articles are always sorted newest-first by ISO `date`, then `updated` (never by `title`). Frontend code is deployed exclusively via Git (`git push` / PR).

## 2. Directory & Module Map

```text
market-news-site/
├── .github/
│   └── workflows/
│       └── ci.yml            # GitHub Actions CI running npm test (PRs & pushes to main)
├── AGENTS.md                 # AI agent instructions & invariants (this file)
├── README.md                 # Human setup, local preview, and deployment guide
├── package.json              # ES module config & npm test script
├── .gitignore                # Excludes gas-sync/, _backup_*/, *.gs, *.zip, .env*
├── index.html                # App shell + strict CSP <meta> + ES module entry
├── style.css                 # Themeable CSS (light/dark, sm/md/lg font scale)
├── manifest.webmanifest      # Same-origin PWA manifest (served from 'self')
├── apple-touch-icon.png      # Same-origin 180x180 PNG icon
├── js/
│   ├── config.js             # Immutable constants (no DOM/storage side effects)
│   ├── state.js              # Centralized app state + localStorage persistence
│   ├── sanitize.js           # Security boundary: allowlist DOM sanitizer & validators
│   ├── data.js               # Fetch (data/index.json light index, lazy monthly chunks, v1 fallback), sort, normalize, filter, tickers
│   ├── render.js             # Pure DOM rendering (uses sanitizeToFragment)
│   └── main.js               # Entry point, routing (#id / #daily), event delegation
├── gas-sync/                 # Hardened GAS reference files (NOT tracked in Git)
│   ├── DriveCollector.gs     # Markdown-only collection & hashed public IDs
│   └── MarkdownConverter.gs  # Safe Markdown-to-HTML converter (NUL-sanitized placeholders)
├── docs/
│   └── SECURITY.md           # Threat model, CSP policy, sanitizer spec
├── data/
│   ├── index.json            # Light list index (no bodies) + months; synced by GAS, loaded first
│   └── market_regime_daily.json  # Daily market-regime banner data (not written by the GAS sync)
├── posts/
│   ├── index.json            # Monthly chunk index (v2: [{ month, count, file }])
│   └── YYYY-MM.json          # Monthly article chunks (synced by GAS)
└── tests/
    ├── helpers/
    │   └── mini-dom.mjs      # Zero-dependency stand-in DOM for sanitizer execution tests
    ├── security.test.mjs     # Zero-dependency Node.js security & unit test suite
    ├── lazy-sort.test.mjs    # Regression tests: date-desc sort (#2) and lazy index search/ticker/trend tags (#3)
    ├── storage.test.mjs      # localStorage blocked/throwing resilience (#4)
    ├── pwa.test.mjs          # PWA manifest, icon & manifest-src 'self' CSP checks (#5)
    ├── sanitize.test.mjs     # XSS payload execution tests against js/sanitize.js (#6)
    ├── chunk-fetch.test.mjs  # Stable cache key, bounded concurrency & failure cooldown (#11)
    └── ci-workflow.test.mjs  # CI least-privilege & SHA-pinning guards (#13)
```

### Strict Dependency DAG (Do Not Introduce Cycles)

```text
config.js ──▶ state.js ──┐
                         ├──▶ data.js ──▶ render.js ──▶ main.js
sanitize.js ─────────────┴──────────────────▲
```

## 3. Security Invariants (MUST NOT VIOLATE)

1. **No Raw `innerHTML` for Untrusted Content**: Article HTML (`article.html`) must ALWAYS be inserted via `sanitizeToFragment()` from `js/sanitize.js` (`element.appendChild(sanitizeToFragment(html))`). Never assign `article.html` directly to a live element's `innerHTML` (parsing into an inert `<template>` is permitted only inside `sanitize.js` and `extractLatestMarketTickers()`).
2. **Allowlist-Only Sanitization**: Never revert `js/sanitize.js` to a denylist. Keep `DROP_SUBTREE_TAGS` blocking `SCRIPT`, `STYLE`, `SVG`, `MATH`, `IFRAME`, `OBJECT`, `EMBED`, `TEMPLATE`, `BASE`, `FORM`, etc., and never allow `on*`, `style`, `xlink:href`, or `formaction` attributes.
3. **Strict CSP in `index.html`**: Keep `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none';`. Never add `'unsafe-inline'`, `'unsafe-eval'`, inline `<script>`, or inline `onclick="..."` handlers.
4. **Path Validation**: Monthly chunk keys loaded from `posts/index.json` (both v2 `{ month, count, file }` objects and v1 strings) must pass `extractValidMonthKeys()` / `isValidMonthKey()` (`/^\d{4}-(0[1-9]|1[0-2])$/`).
5. **Deployment Boundary**: GAS scheduled trigger (`syncDriveToGitHub()` in `Main.gs`) must ONLY sync article data (`posts/index.json` + `posts/YYYY-MM.json`). Never put `syncSiteAssetsManual()` on a timer; deploy frontend code via Git.
6. **No Raw HTML in GAS**: `DriveCollector.gs` must convert `data.markdown` via `convertMarkdownToHtml()`; never pass through raw `data.html`.
7. **No Drive File IDs in Public JSON**: Article IDs must use deterministic hashes (`art_<sha256_16>`), never raw Google Drive File IDs.
8. **No Backups or Secrets in Git**: Never remove `_backup_*/`, `gas-sync/`, or `*.gs` from `.gitignore`.

## 4. Article Data Schema (`posts/index.json` & `posts/YYYY-MM.json`)

- `posts/index.json` (v2): `{ version: 2, updatedAt, totalArticles, months: [{ month: "YYYY-MM", count, file }] }` (the field is `totalArticles`, not `totalCount`).
- `data/index.json` (v1, light index): `{ version: 1, updatedAt, totalArticles, months: [{ month, count, file }], articles: [...] }`. Each `articles` entry carries metadata only (`id`, `title`, `date`, `updated`, `section`, `category`, `tags`, `watchAssets`, `regimeTag`, `headlines`, `month`) and **no** `html` / `plainText` / `summary`; those come from the matching `posts/YYYY-MM.json` chunk.
- `data/market_regime_daily.json`: optional daily banner object (`date`, `updated_utc`, `regime`, `coinbasePremium`, `deribit25dSkew`, `fundingRates`, `metrics[]`, `summary`, ...). It is validated by `validateMarketRegimeDaily()`, rendered fail-soft (404/invalid → banner hidden), and every value is HTML-escaped on render.
- Each entry in `posts/YYYY-MM.json` (or legacy `posts/articles.json`):

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Deterministic public ID (`art_<16-hex>`). |
| `title` | `string` | Canonical title (e.g., `2026-12-08_2100_クリプト見解ダイジェスト`). |
| `section` | `'briefing' \| 'digest'` | Top-level tab classification. |
| `category` | `string` | Sub-filter label (`朝`, `昼`, `夕`, `夜`, `速報`, `週次`, `ダイジェスト`, `過去アーカイブ`, `市況`). |
| `date` | `string` | `YYYY-MM-DD`. |
| `updated` | `string` | `YYYY-MM-DD HH:mm` (JST). |
| `summary` | `string` | Short preview text (plain text). |
| `tags` | `string[]` | Up to 8 tags (auto-extracted from `AUTO_TAG_KEYWORDS` if empty). |
| `plainText` | `string` | Searchable plain text (max 10,000 chars). |
| `html` | `string` | Rendered HTML generated from Markdown by GAS (re-sanitized client-side). |

## 5. Verification Commands

Run before committing any change:

```bash
# Run all security & unit tests (requires Node.js 20.11+; CI uses Node 22)
npm test
# Scope: package.json runs `node --test "tests/*.test.mjs"`, automatically executing
# every tests/*.test.mjs suite locally and in GitHub Actions CI (.github/workflows/ci.yml).

# Run a single suite
node --test tests/security.test.mjs

# Local preview (ES modules require HTTP, not file://)
python3 -m http.server 8000
```
