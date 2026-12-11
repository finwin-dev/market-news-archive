# AGENTS.md — Market News Archive (`market-news-site`)

This document is the authoritative engineering guide for AI coding agents working on `market-news-site` (deployed to GitHub Pages from `finwin-dev/market-news-archive`).

## 1. Architecture Overview

- **Hosting**: Static GitHub Pages (zero build step, zero external CDN dependencies).
- **Frontend**: Native ES Modules under `js/`, loaded via `<script type="module" src="js/main.js"></script>`.
- **Data Pipeline**: A 5-file Google Apps Script project (`market-news-archive-sync`: `Config.gs`, `Main.gs`, `GitHubGitApi.gs`, `DriveCollector.gs`, `MarkdownConverter.gs`) syncs **data only** (`posts/index.json` + `posts/YYYY-MM.json`) from Google Drive to GitHub via the Git Data API (atomic commits). Frontend code is deployed exclusively via Git (`git push` / PR).

## 2. Directory & Module Map

```text
market-news-site/
├── AGENTS.md                 # AI agent instructions & invariants (this file)
├── README.md                 # Human setup, local preview, and deployment guide
├── package.json              # ES module config & npm test script
├── .gitignore                # Excludes gas-sync/, _backup_*/, *.gs, *.zip, .env*
├── index.html                # App shell + strict CSP <meta> + ES module entry
├── style.css                 # Themeable CSS (light/dark, sm/md/lg font scale)
├── js/
│   ├── config.js             # Immutable constants (no DOM/storage side effects)
│   ├── state.js              # Centralized app state + localStorage persistence
│   ├── sanitize.js           # Security boundary: allowlist DOM sanitizer & validators
│   ├── data.js               # Fetch (v2 monthly index + v1 fallback), normalize, filter, tickers
│   ├── render.js             # Pure DOM rendering (uses sanitizeToFragment)
│   └── main.js               # Entry point, routing (#id / #daily), event delegation
├── gas-sync/                 # Hardened GAS reference files (NOT tracked in Git)
│   ├── DriveCollector.gs     # Markdown-only collection & hashed public IDs
│   └── MarkdownConverter.gs  # Safe Markdown-to-HTML converter (NUL-sanitized placeholders)
├── docs/
│   └── SECURITY.md           # Threat model, CSP policy, sanitizer spec
├── posts/
│   ├── index.json            # Monthly chunk index (v2: [{ month, count, file }])
│   └── YYYY-MM.json          # Monthly article chunks (synced by GAS)
└── tests/
    └── security.test.mjs     # Zero-dependency Node.js security & unit test suite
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

- `posts/index.json` (v2): `{ version: 2, updatedAt, totalCount, months: [{ month: "YYYY-MM", count, file }] }`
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
# Run security & unit tests (requires Node.js 18+)
npm test

# Local preview (ES modules require HTTP, not file://)
python3 -m http.server 8000
```
