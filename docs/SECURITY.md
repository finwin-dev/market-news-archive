# Security Architecture & Operations (`docs/SECURITY.md`)

## 1. Threat Model

| Threat | Entry Point | Mitigation |
| --- | --- | --- |
| Stored XSS via article payload | Compromised or prompt-injected briefing JSON in Drive | `DriveCollector.gs` rejects raw `data.html` (Markdown-only); `MarkdownConverter.gs` strips `\u0000` before placeholder substitution; client reconstructs DOM via allowlist `sanitizeToFragment()`; strict `<meta>` CSP blocks inline/external scripts. |
| Supply-chain code tampering | Unauthorized file added to Drive site folder | `syncDriveToGitHub()` in `Main.gs` syncs `posts/` data only (never auto-deploys frontend code); frontend changes deploy via Git. |
| Over-privileged GitHub token | Compromise of GAS project | Fine-Grained PAT in GAS ScriptProperties scoped solely to `finwin-dev/market-news-archive` (`Contents: Read and write`). |
| Path traversal in chunked JSON | Corrupted `posts/index.json` | Strict regex validation via `extractValidMonthKeys()` / `isValidMonthKey()` (`/^\d{4}-(0[1-9]|1[0-2])$/`). |
| Exposure of vulnerable backups | Accidental `git add .` | `.gitignore` blocks `_backup_*/`, `gas-sync/`, `*.gs`, `*.zip`. |
| Drive File ID leakage | Public `posts/YYYY-MM.json` | `DriveCollector.gs` generates deterministic public IDs (`art_<sha256_16>`) instead of raw Drive File IDs. |
| Prototype pollution | Malicious category/tag/title keys in JSON | Null-prototype maps (`Object.create(null)`) used in both frontend and GAS. |
| Client-side UI freeze (DoS) | Rapid 1-char search queries on long daily view | 180ms search debounce (`SEARCH_DEBOUNCE_MS`) and highlight cap (`MAX_HIGHLIGHT_MARKS = 500`). |

## 2. Content Security Policy (CSP)

Configured in `index.html`:

```text
default-src 'none';
script-src 'self';
style-src 'self';
connect-src 'self';
img-src 'self' data:;
manifest-src 'self' data:;
base-uri 'none';
form-action 'none';
```

- `data:` is restricted strictly to `img-src` (inline SVG favicon) and `manifest-src`. The PWA manifest (`manifest.webmanifest`) and `apple-touch-icon.png` are now loaded from `'self'`, so `manifest-src ... data:` is no longer required by the page itself; it is left unchanged here and can be tightened in a dedicated CSP change.
- `frame-ancestors` is not supported in `<meta>` CSP; if clickjacking protection is needed in the future, place a reverse proxy (e.g., Cloudflare) in front of GitHub Pages to emit HTTP security headers.

## 3. HTML Sanitizer Specification (`js/sanitize.js`)

- **Strategy**: Parse into an inert `<template>` and recursively clone into a fresh `DocumentFragment` using `document.createElement` / `document.createTextNode` (single-parse DOM insertion prevents mXSS).
- **Allowed Tags**: `h1`–`h6`, `p`, `br`, `hr`, `ul`, `ol`, `li`, `strong`, `b`, `em`, `i`, `code`, `pre`, `blockquote`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `a`, `div`, `span`.
- **Subtree-Dropped Tags**: `script`, `style`, `iframe`, `object`, `embed`, `applet`, `svg`, `math`, `template`, `noscript`, `noframes`, `head`, `title`, `meta`, `link`, `base`, `form`, `input`, `button`, `textarea`, `select`, `option`.
- **Allowed Attributes**:
  - `a`: `href` (only `http:`, `https:`, or `#Alphanumeric_-`), automatically forcing `target="_blank" rel="noopener noreferrer"` on external links.
  - `div`: `class="table-wrap"` only.
  - `th`, `td`: numeric `colspan` / `rowspan` (1–2 digits).
  - All other attributes (`on*`, `style`, `xlink:href`, `formaction`, `srcdoc`, `srcset`, etc.) are never copied.

## 4. Operational Checklist

- [x] Confirm Google Drive folders (`market-news-site` and archive folder) remain **Restricted (Owner only)**.
- [ ] Rotate the GitHub Fine-Grained PAT periodically (e.g., every 90 days).
- [ ] Ensure old root `app.js` and `_backup_*/` are removed from the local Git working tree before pushing.
- [ ] Run `npm test` after any frontend or GAS modification.
