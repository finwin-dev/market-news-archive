# Market News Archive (`finwin-dev/market-news-archive`)

Static archive viewer (GitHub Pages) + automated Google Drive -> GitHub sync (Google Apps Script via `clasp`).

## Directory & Module Map

### Frontend (`index.html`, `style.css`, `js/`)
Native ES Modules with a strict acyclic dependency graph:
```
js/config.js      (constants: STORAGE_KEYS, SUB_FILTERS, AUTO_TAG_KEYWORDS, TICKER_TARGETS)
js/sanitize.js    (allowlist sanitizeHtml(), escapeHtml())
js/state.js       (reactive UI state, localStorage persistence, theme/font)  -> config.js
js/articles.js    (monthly loader, normalization, filtering, ticker parsing) -> config.js, state.js, sanitize.js
js/render.js      (DOM rendering: ticker, trends, list, reader, TOC, pager)    -> config.js, state.js, sanitize.js, articles.js
js/main.js        (event wiring, IME/debounced search, ResizeObserver, init) -> config.js, state.js, articles.js, render.js
```

### GAS Sync (`gas-sync/`, gitignored)
Managed via `clasp` (`scriptId` in `gas-sync/.clasp.json`):
- `gas-sync/Config.gs` — Drive folder IDs, GitHub repo constants, `getGitHubToken_()`.
- `gas-sync/Main.gs` — `syncDriveToGitHub()` (15-min trigger, posts only) & `syncSiteAssetsManual()` (manual only).
- `gas-sync/DriveCollector.gs` — Reads `.json` + cached legacy Google Docs, groups into monthly bundles, fixes `週次` category & Markdown export unescaping.
- `gas-sync/MarkdownConverter.gs` — Markdown -> HTML converter (`<thead>`/`<tbody>` tables, code-first inline masking).
- `gas-sync/GitHubGitApi.gs` — Atomic Git Data API (`git/trees`, `git/blobs`, `git/commits`, `git/refs`) avoiding the 1 MB Contents API limit.

## Data Schema (`posts/`)
- `posts/index.json` (v2): `{ version: 2, updatedAt, totalArticles, months: [{ month: "YYYY-MM", count, file: "posts/YYYY-MM.json" }] }`
- `posts/YYYY-MM.json`: Array of `{ id, title, section ("briefing"|"digest"), category, date, updated, summary, tags, plainText, html }` sorted newest-first.
- `js/articles.js` loads the latest 2 months (>= 60 articles) on startup and fetches older months on demand via `.load-more-months-btn`.

## Security & Operational Invariants
- **HTML Sanitization**: `js/sanitize.js` enforces a strict tag and attribute allowlist (no `<script>`, `<svg>`, `<math>`, `<form>`, `on*`, `style`, `id`, or non-`http(s)` links).
- **15-Minute Trigger Scope**: `syncDriveToGitHub()` only updates `posts/index.json` + `posts/YYYY-MM.json` and deletes legacy `posts/articles.json` once monthly files are generated. Site assets (`index.html`, `style.css`, `js/`) are deployed via Git (`git push origin main`), never automatically by the 15-min trigger.
- **Git Exclusions**: `gas-sync/`, `_backup_*/`, and `*.gdoc` are excluded in `.gitignore`.

## Deploy & Verify
- Frontend: `git push origin main` (GitHub Pages builds from `main` / `/`).
- GAS: `cd gas-sync && clasp push --force`
