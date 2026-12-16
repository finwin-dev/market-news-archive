# Market News Archive — Architecture & Data Schema

Reference companion to [AGENTS.md](../AGENTS.md). See [docs/SECURITY.md](SECURITY.md) for threat model, CSP policy, and sanitizer rules.

## 1. Architecture Overview

- **Hosting**: Static GitHub Pages (zero build step, zero external CDN dependencies).
- **Frontend**: Native ES Modules under `js/`, loaded via `<script type="module" src="js/main.js"></script>`.
- **Data Pipeline**: A 5-file Google Apps Script project (`market-news-archive-sync`: `Config.gs`, `Main.gs`, `GitHubGitApi.gs`, `DriveCollector.gs`, `MarkdownConverter.gs`) syncs **data only** (`posts/index.json`, `posts/YYYY-MM.json`, and the lightweight list index `data/index.json`) from Google Drive to GitHub via the Git Data API (atomic commits). `data/market_regime_daily.json` is NOT written by this sync (GAS treats it as a protected path and never deletes it); it is produced outside this repo.
- **Load strategy**: `fetchArticlesData()` loads `data/index.json` first (metadata only, no bodies) for an instant list; full bodies (`html`, `plainText`, `summary`) are fetched lazily per month from `posts/YYYY-MM.json` (`ensureMonthChunkLoaded()` / `ensureAllMonthChunksLoaded()`), which keeps body search, the ticker bar and trend tags working for not-yet-loaded months. Fallbacks: `posts/index.json` + monthly chunks, then legacy `posts/articles.json`. Articles are always sorted newest-first by ISO `date`, then `updated` (never by `title`). Frontend code is deployed exclusively via Git (`git push` / PR).

## 2. Directory & Module Map

```text
market-news-site/
├── .github/workflows/ci.yml  # GitHub Actions CI running npm test (PRs & pushes to main)
├── AGENTS.md                 # AI agent entry guide & invariants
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
├── docs/
│   ├── ARCHITECTURE_AND_SCHEMA.md
│   └── SECURITY.md           # Threat model, CSP policy, sanitizer spec
├── data/
│   ├── index.json            # Light list index (no bodies) + months; synced by GAS, loaded first
│   └── market_regime_daily.json  # Daily market-regime banner data (not written by GAS sync)
├── posts/
│   ├── index.json            # Monthly chunk index (v2: [{ month, count, file }])
│   └── YYYY-MM.json          # Monthly article chunks (synced by GAS)
└── tests/                    # Node.js built-in test runner suites (tests/*.test.mjs)
```

### Strict Dependency DAG (Do Not Introduce Cycles)

```text
config.js ──▶ state.js ──┐
                         ├──▶ data.js ──▶ render.js ──▶ main.js
sanitize.js ─────────────┴──────────────────▲
```

## 3. Article Data Schema (`posts/index.json` & `posts/YYYY-MM.json`)

- `posts/index.json` (v2): `{ version: 2, updatedAt, totalArticles, months: [{ month: "YYYY-MM", count, file }] }` (the field is `totalArticles`, not `totalCount`).
- `data/index.json` (v1, light index): `{ version: 1, updatedAt, totalArticles, months: [{ month, count, file }], articles: [...] }`. Each `articles` entry carries metadata only (`id`, `title`, `date`, `updated`, `section`, `category`, `tags`, `watchAssets`, `regimeTag`, `headlines`, `month`) and **no** `html` / `plainText` / `summary`; those come from the matching `posts/YYYY-MM.json` chunk.
- `data/market_regime_daily.json`: optional daily banner object (`date`, `updated_utc`, `regime`, `coinbasePremium`, `deribit25dSkew`, `fundingRates`, `metrics[]`, `summary`, ...). Validated by `validateMarketRegimeDaily()`, rendered fail-soft (404/invalid -> banner hidden), HTML-escaped on render.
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
| `plainText` | `string` | Searchable plain text. |
| `html` | `string` | Rendered HTML generated from Markdown by GAS (re-sanitized client-side). |
