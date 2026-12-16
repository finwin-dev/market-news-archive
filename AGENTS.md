# AGENTS.md — Market News Archive (`market-news-site`)
Static GitHub Pages SPA (`js/*.js` ES Modules, zero build step, `finwin-dev/market-news-archive`).
For architecture, DAG, and JSON schemas see [docs/ARCHITECTURE_AND_SCHEMA.md](docs/ARCHITECTURE_AND_SCHEMA.md); for threat model/CSP see [docs/SECURITY.md](docs/SECURITY.md).

## Safety & Boundaries (Common 3 Guards)
- Do not read, scan, modify, or commit `.secrets` / `.secrets/` or `OmniWealthBackup` (`.secrets` / `OmniWealthBackup` 禁止).
- Never print, log, echo, expose, or commit API keys, tokens, credentials, or `.env*` / `.secrets` contents (シークレット出力禁止).
- Do not access, read, or modify files outside this repository root unless explicitly instructed by the user (越境禁止).

## Security Invariants (MUST NOT VIOLATE)
1. **No Raw `innerHTML`**: Always insert `article.html` via `sanitizeToFragment()` (`js/sanitize.js`); inert `<template>` parsing is allowed only inside `sanitize.js` and `extractLatestMarketTickers()`.
2. **Allowlist-Only Sanitization**: Never revert `js/sanitize.js` to a denylist; keep `DROP_SUBTREE_TAGS` blocking `SCRIPT`/`STYLE`/`SVG`/`MATH`/`IFRAME`/`OBJECT`/`EMBED`/`TEMPLATE`/`BASE`/`FORM` and block `on*`/`style`/`xlink:href`/`formaction`.
3. **Strict CSP (`index.html`)**: Keep `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none';` with zero `'unsafe-inline'`, `'unsafe-eval'`, or inline handlers.
4. **Path Validation**: Validate monthly chunk keys from `posts/index.json` via `extractValidMonthKeys()` / `isValidMonthKey()`.
5. **Deployment & GAS Boundary**: GAS trigger (`syncDriveToGitHub()`) syncs data only (`data/index.json`, `posts/*.json`) while preserving protected paths (`data/market_regime_daily.json`); convert `data.markdown` via `convertMarkdownToHtml()`; use deterministic hashed IDs (`art_<sha256_16>`); deploy frontend code via Git only.
6. **No Backups or Secrets in Git**: Keep `_backup_*/`, `gas-sync/`, and `*.gs` in `.gitignore`.

## Verification & Doc Sync (Drift Guard)
```bash
npm test
node --test tests/security.test.mjs
```
- **Doc Sync**: If `js/sanitize.js`, `index.html` CSP, or GAS security rules change, update `docs/SECURITY.md`; if `js/data.js`, `posts/`, or `data/` schema changes, update `docs/ARCHITECTURE_AND_SCHEMA.md`.
