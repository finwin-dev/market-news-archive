/**
 * @fileoverview Article data fetching, normalization, filtering, and market ticker extraction.
 * Depends on config.js and sanitize.js.
 */

import {
  AUTO_TAG_KEYWORDS,
  MARKET_TICKER_TARGETS,
  MAX_MONTHLY_CHUNKS
} from './config.js';
import { isValidMonthKey } from './sanitize.js';

const loadedMonths = new Set();
const inFlightMonths = new Map();
/** month -> timestamp (ms) of the last failed chunk fetch; avoids re-hammering a broken chunk on every keystroke. */
const failedMonths = new Map();
let inFlightAllChunks = null;

/** Max monthly chunks fetched at the same time when loading many (e.g. for body search). */
export const CHUNK_FETCH_CONCURRENCY = 2;
/** After a failed chunk fetch, do not retry the same chunk for this long. */
export const CHUNK_RETRY_COOLDOWN_MS = 30000;

/**
 * Resets internal monthly chunk fetch caches (primarily for unit tests).
 */
export function resetChunkCache() {
  loadedMonths.clear();
  inFlightMonths.clear();
  failedMonths.clear();
  inFlightAllChunks = null;
}

/**
 * Same-origin JSON fetch that always revalidates with the server (ETag / If-None-Match) instead of
 * appending a unique `?v=Date.now()` query: unchanged files come back as cheap 304 responses and the
 * URL stays a stable cache key, while updates published by the sync job are still picked up immediately.
 * @param {string} url
 */
function fetchRevalidated(url) {
  return fetch(url, { cache: 'no-cache' });
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cmpDescStr(x, y) {
  if (x === y) return 0;
  return x < y ? 1 : -1;
}

/**
 * Comparator: newest article first. Orders by ISO date (YYYY-MM-DD) desc, then updated desc,
 * then title desc (code-unit order, locale independent), then id desc.
 * Never sorts by title alone, so non-ISO titles cannot be pinned above newer articles.
 * Articles without a valid ISO date sort last.
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 */
export function compareArticlesDesc(a, b) {
  const da = ISO_DATE_RE.test(String(a?.date || '')) ? String(a.date) : '';
  const db = ISO_DATE_RE.test(String(b?.date || '')) ? String(b.date) : '';
  return (
    cmpDescStr(da, db) ||
    cmpDescStr(String(a?.updated || ''), String(b?.updated || '')) ||
    cmpDescStr(String(a?.title || ''), String(b?.title || '')) ||
    cmpDescStr(String(a?.id || ''), String(b?.id || ''))
  );
}

/**
 * Comparator: oldest article first (exact reverse of compareArticlesDesc), used for the daily view.
 */
export function compareArticlesAsc(a, b) {
  return compareArticlesDesc(b, a);
}

/** Max number of newest briefings scanned for market tickers. */
const TICKER_SOURCE_LIMIT = 10;

/**
 * Returns the newest briefing articles that feed the market ticker bar (expects allArticles sorted newest first).
 * @param {Array<Record<string, any>>} allArticles
 */
export function getTickerSourceArticles(allArticles) {
  return allArticles.filter(a => a.section === 'briefing').slice(0, TICKER_SOURCE_LIMIT);
}

function monthKeyOf(article) {
  if (isValidMonthKey(article?.month)) return article.month;
  const derived = String(article?.date || '').slice(0, 7);
  return isValidMonthKey(derived) ? derived : '';
}

/**
 * Lists validated month keys referenced by articles whose monthly chunk has not been loaded yet (newest first).
 * @param {Array<Record<string, any>>} allArticles
 * @returns {string[]}
 */
export function getUnloadedMonthKeys(allArticles) {
  const keys = new Set();
  for (const a of Array.isArray(allArticles) ? allArticles : []) {
    const key = monthKeyOf(a);
    if (key && !loadedMonths.has(key)) keys.add(key);
  }
  return [...keys].sort().reverse();
}

/**
 * Loads several monthly chunks with bounded concurrency (CHUNK_FETCH_CONCURRENCY), in the given order.
 * Chunks already loaded or in flight are never fetched twice. Resolves true only when every chunk loaded.
 * @param {string[]} monthKeys
 * @param {Array<Record<string, any>>} allArticles
 * @param {{ onChunkLoaded?: (monthKey: string) => void }} [opts] Called after each chunk is merged (progressive UI refresh).
 * @returns {Promise<boolean>}
 */
export async function ensureMonthChunksLoaded(monthKeys, allArticles, opts = {}) {
  const queue = [...new Set(monthKeys)];
  const results = [];
  const worker = async () => {
    while (queue.length) {
      const month = queue.shift();
      const wasLoaded = loadedMonths.has(month);
      const ok = await ensureMonthChunkLoaded(month, allArticles);
      results.push(ok);
      if (ok && !wasLoaded && typeof opts.onChunkLoaded === 'function') {
        try { opts.onChunkLoaded(month); } catch (_) {}
      }
    }
  };
  const workers = Array.from({ length: Math.min(CHUNK_FETCH_CONCURRENCY, queue.length) }, worker);
  await Promise.all(workers);
  return results.every(Boolean);
}

/**
 * Loads every monthly chunk that is still missing so body text (plainText/summary/tags) is searchable.
 * Concurrent callers (e.g. repeated searches) share one in-flight run.
 * @param {Array<Record<string, any>>} allArticles
 * @param {{ onChunkLoaded?: (monthKey: string) => void }} [opts]
 * @returns {Promise<boolean>}
 */
export async function ensureAllMonthChunksLoaded(allArticles, opts = {}) {
  if (inFlightAllChunks) return await inFlightAllChunks;
  const run = ensureMonthChunksLoaded(getUnloadedMonthKeys(allArticles), allArticles, opts);
  const tracked = run.finally(() => {
    if (inFlightAllChunks === tracked) inFlightAllChunks = null;
  });
  inFlightAllChunks = tracked;
  return await tracked;
}

/**
 * Loads the monthly chunks that hold the bodies of the newest briefings used by the ticker bar.
 * @param {Array<Record<string, any>>} allArticles
 * @returns {Promise<boolean>}
 */
export async function ensureTickerSourcesLoaded(allArticles) {
  const keys = getTickerSourceArticles(allArticles)
    .filter(a => !a.bodyLoaded && !a.html)
    .map(monthKeyOf)
    .filter(Boolean);
  return await ensureMonthChunksLoaded(keys, allArticles);
}

/**
 * Normalizes a raw article JSON record into a consistent frontend shape.
 * @param {Record<string, any>} a
 */
export function normalizeArticle(a) {
  const title = String(a?.title || '');
  const rawCategory = String(a?.category || '').trim();
  const rawSection = String(a?.section || '').trim().toLowerCase();

  const isSmartMoney =
    rawSection === 'smartmoney' ||
    rawCategory.toLowerCase() === 'smartmoney' ||
    rawCategory === '暗号資産プロ考察' ||
    rawCategory === 'プロ考察' ||
    rawCategory === 'プロ見解考察' ||
    /smartmoney/i.test(title) ||
    title.includes('暗号資産プロ考察') ||
    title.includes('プロ考察') ||
    title.includes('プロ見解');

  const isDigest =
    isSmartMoney ||
    rawSection === 'digest' ||
    title.includes('ダイジェスト') ||
    title.includes('見解') ||
    rawCategory === 'ダイジェスト' ||
    rawCategory === '過去アーカイブ';

  const section = isDigest ? 'digest' : 'briefing';
  let category = rawCategory;
  if (isSmartMoney) {
    category = 'プロ考察';
  } else if (!category) {
    if (isDigest) {
      category = title.includes('アーカイブ') ? '過去アーカイブ' : 'ダイジェスト';
    } else if (title.includes('週次')) category = '週次';
    else if (title.includes('速報')) category = '速報';
    else if (title.includes('朝')) category = '朝';
    else if (title.includes('昼')) category = '昼';
    else if (title.includes('夕')) category = '夕';
    else if (title.includes('夜')) category = '夜';
    else category = '市況';
  }

  const dateMatch = title.match(/(\d{4}-\d{2}-\d{2})/);
  const date = a?.date || (dateMatch ? dateMatch[1] : (a?.updated || '').slice(0, 10) || '日付不明');
  const summary = String(a?.summary || '').trim();
  const plainText = String(a?.plainText || '');
  let tags = Array.isArray(a?.tags) ? a.tags.map(t => String(t).trim()).filter(Boolean) : [];

  if (!tags.length) {
    const hay = `${title} ${plainText}`;
    tags = AUTO_TAG_KEYWORDS.filter(kw => hay.includes(kw)).slice(0, 5);
  }

  const regimeTag = typeof a?.regimeTag === 'string' ? a.regimeTag.trim().slice(0, 40) : '';
  const headlines = Array.isArray(a?.headlines)
    ? a.headlines.map(h => String(h ?? '').trim()).filter(Boolean).slice(0, 3)
    : [];
  const watchAssets = Array.isArray(a?.watchAssets)
    ? a.watchAssets.map(w => String(w ?? '').trim()).filter(Boolean).slice(0, 12)
    : [];
  const upcomingEvents = Array.isArray(a?.upcomingEvents)
    ? a.upcomingEvents.map(ev => String(ev ?? '').trim()).filter(Boolean).slice(0, 8)
    : [];

  const derivedMonth = String(date).slice(0, 7);
  const month = isValidMonthKey(a?.month)
    ? a.month
    : (isValidMonthKey(derivedMonth) ? derivedMonth : '');

  const html = typeof a?.html === 'string' ? a.html : '';
  const bodyLoaded = html.length > 0;
  const readMin = plainText
    ? Math.max(1, Math.round(plainText.length / 500))
    : (Number(a?.readMin) > 0 ? Number(a.readMin) : 1);

  return {
    ...a,
    id: String(a?.id || title),
    title,
    section,
    category,
    date,
    month,
    summary,
    tags,
    regimeTag,
    headlines,
    watchAssets,
    upcomingEvents,
    plainText,
    html,
    bodyLoaded,
    readMin
  };
}

/**
 * Formats an article title by stripping leading YYYY-MM-DD_ prefix and formatting HHMM.
 * @param {string} title
 * @returns {string}
 */
export function formatDisplayTitle(title) {
  const s = String(title || '');
  const m = s.match(/^\d{4}-\d{2}-\d{2}_(\d{2})(\d{2})_(.+)$/);
  if (m) return `${m[1]}:${m[2]} ${m[3]}`;
  return s.replace(/^\d{4}-\d{2}-\d{2}_/, '');
}

/**
 * Extracts validated YYYY-MM keys from posts/index.json months array.
 * Supports both v2 objects ({ month: "2026-12", count, file }) and v1 strings ("2026-12").
 * @param {unknown} months
 * @param {number} [limit=MAX_MONTHLY_CHUNKS]
 * @returns {string[]}
 */
export function extractValidMonthKeys(months, limit = MAX_MONTHLY_CHUNKS) {
  if (!Array.isArray(months)) return [];
  return months
    .map(entry => (typeof entry === 'string' ? entry : entry?.month))
    .filter(isValidMonthKey)
    .slice(0, limit);
}

/**
 * Fetches lightweight index (data/index.json) first for instant list & filtering,
 * falling back to monthly bundles (posts/index.json + posts/YYYY-MM.json) and legacy posts/articles.json.
 * @returns {Promise<Array<Record<string, any>>>}
 */
export async function fetchArticlesData() {
  try {
    const lightRes = await fetchRevalidated('data/index.json');
    if (lightRes && lightRes.ok) {
      const idx = await lightRes.json();
      const entries = Array.isArray(idx)
        ? idx
        : (Array.isArray(idx?.articles) ? idx.articles : []);
      if (entries.length) return entries;
    }
  } catch (_) {}

  try {
    const idxRes = await fetchRevalidated('posts/index.json');
    if (idxRes && idxRes.ok) {
      const idx = await idxRes.json();
      const validMonths = extractValidMonthKeys(idx?.months);
      if (validMonths.length) {
        const chunks = await Promise.all(
          validMonths.map(m =>
            fetchRevalidated(`posts/${m}.json`)
              .then(r => {
                if (!r || !r.ok) return [];
                loadedMonths.add(m);
                return r.json();
              })
              .catch(() => [])
          )
        );
        const merged = chunks.flat();
        if (merged.length) return merged;
      }
    }
  } catch (_) {}

  const res = await fetchRevalidated('posts/articles.json');
  if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'unknown'));
  return await res.json();
}

/**
 * Lazily fetches a validated monthly chunk (posts/YYYY-MM.json) and merges full bodies into allArticles.
 * @param {string} monthKey
 * @param {Array<Record<string, any>>} allArticles
 * @returns {Promise<boolean>}
 */
export async function ensureMonthChunkLoaded(monthKey, allArticles) {
  if (!isValidMonthKey(monthKey)) return false;
  if (loadedMonths.has(monthKey)) return true;

  const failedAt = failedMonths.get(monthKey);
  if (failedAt !== undefined && Date.now() - failedAt < CHUNK_RETRY_COOLDOWN_MS) return false;

  if (inFlightMonths.has(monthKey)) {
    return await inFlightMonths.get(monthKey);
  }

  const promise = (async () => {
    try {
      const res = await fetchRevalidated(`posts/${monthKey}.json`);
      if (!res || !res.ok) {
        failedMonths.set(monthKey, Date.now());
        return false;
      }
      const chunk = await res.json();
      if (!Array.isArray(chunk)) {
        failedMonths.set(monthKey, Date.now());
        return false;
      }

      if (Array.isArray(allArticles)) {
        for (const rawItem of chunk) {
          const full = normalizeArticle(rawItem);
          const existing = allArticles.find(a => a.id === full.id || (a.title && a.title === full.title));
          if (existing) {
            Object.assign(existing, full);
          } else {
            allArticles.push(full);
          }
        }
        // Chunk merge may add or re-date articles; keep newest-first order.
        allArticles.sort(compareArticlesDesc);
      }
      loadedMonths.add(monthKey);
      failedMonths.delete(monthKey);
      return true;
    } catch (_) {
      failedMonths.set(monthKey, Date.now());
      return false;
    } finally {
      inFlightMonths.delete(monthKey);
    }
  })();

  inFlightMonths.set(monthKey, promise);
  return await promise;
}

/**
 * Ensures the full HTML body of an article is loaded by lazily fetching its monthly chunk if needed.
 * @param {Record<string, any>} article
 * @param {Array<Record<string, any>>} allArticles
 * @returns {Promise<Record<string, any>>}
 */
export async function ensureArticleBody(article, allArticles) {
  if (!article || article.bodyLoaded || article.html) return article;
  const monthKey = isValidMonthKey(article.month)
    ? article.month
    : (isValidMonthKey(String(article.date || '').slice(0, 7)) ? String(article.date).slice(0, 7) : '');
  if (!monthKey) return article;
  await ensureMonthChunkLoaded(monthKey, allArticles);
  return (Array.isArray(allArticles) && allArticles.find(a => a.id === article.id)) || article;
}

/**
 * Filters articles according to active UI filters (section/category × selectedTag × keyword) and search query.
 * @param {object} appState
 * @param {string} query
 */
export function getFilteredArticles(appState, query) {
  const q = String(query || '').trim().toLowerCase();
  const selectedTag = String(appState.selectedTag || '').trim().toLowerCase();

  return appState.allArticles.filter(a => {
    const secOk = appState.currentSection === 'all' || a.section === appState.currentSection;
    const catOk =
      appState.currentCategory === 'all' ||
      (appState.currentCategory === 'ダイジェスト'
        ? a.section === 'digest' && (appState.currentSection === 'all' || a.category === 'ダイジェスト')
        : a.category === appState.currentCategory);
    const tagOk =
      !selectedTag ||
      (Array.isArray(a.tags) && a.tags.some(t => String(t).toLowerCase() === selectedTag)) ||
      (Array.isArray(a.watchAssets) && a.watchAssets.some(w => String(w).toLowerCase() === selectedTag));
    const unreadOk = !appState.filterUnreadOnly || !appState.readIds.has(a.id);
    const bmOk = !appState.filterBookmarkedOnly || appState.bookmarkIds.has(a.id);
    const qOk =
      !q ||
      a.title.toLowerCase().includes(q) ||
      (a.summary || '').toLowerCase().includes(q) ||
      (a.plainText || '').toLowerCase().includes(q) ||
      (a.category || '').toLowerCase().includes(q) ||
      (a.regimeTag || '').toLowerCase().includes(q) ||
      (Array.isArray(a.tags) && a.tags.some(t => String(t).toLowerCase().includes(q))) ||
      (Array.isArray(a.watchAssets) && a.watchAssets.some(w => String(w).toLowerCase().includes(q))) ||
      (Array.isArray(a.headlines) && a.headlines.some(h => String(h).toLowerCase().includes(q)));
    return secOk && catOk && tagOk && unreadOk && bmOk && qOk;
  });
}

/**
 * Validates the schema of data/market_regime_daily.json.
 * Returns the validated object or null if invalid/empty.
 * @param {unknown} raw
 * @returns {Record<string, any> | null}
 */
export function validateMarketRegimeDaily(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const hasValidScalar = v =>
    (typeof v === 'string' && v.trim().length > 0) ||
    (typeof v === 'number' && Number.isFinite(v));

  const hasValidMetric = v => {
    if (hasValidScalar(v)) return true;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.keys(v).length > 0;
    }
    return false;
  };

  const hasRegime = hasValidScalar(raw.regime) || hasValidScalar(raw.regimeTag);
  const hasCoinbase = hasValidMetric(raw.coinbasePremium);
  const hasSkew = hasValidMetric(raw.deribit25dSkew) || hasValidMetric(raw.skew25d);
  const hasFr =
    hasValidMetric(raw.fundingRates) ||
    hasValidMetric(raw.majorFr) ||
    hasValidMetric(raw.fr) ||
    (Array.isArray(raw.fundingRates) && raw.fundingRates.length > 0);
  const hasMetrics = Array.isArray(raw.metrics) && raw.metrics.length > 0;

  if (!hasRegime && !hasCoinbase && !hasSkew && !hasFr && !hasMetrics) {
    return null;
  }

  return raw;
}

/**
 * Fail-soft fetcher for same-origin data/market_regime_daily.json.
 * Returns null silently on 404, network error, parse failure, or invalid schema.
 * @returns {Promise<Record<string, any> | null>}
 */
export async function fetchMarketRegimeDaily() {
  try {
    const res = await fetchRevalidated('data/market_regime_daily.json');
    if (!res || !res.ok) return null;
    const raw = await res.json();
    return validateMarketRegimeDaily(raw);
  } catch (_) {
    return null;
  }
}

/**
 * Extracts the latest market indicator values from recent briefing HTML tables.
 * Uses an inert <template> element so no scripts or subresources execute.
 * @param {Array<Record<string, any>>} allArticles
 */
export function extractLatestMarketTickers(allArticles) {
  const found = Object.create(null);
  const briefings = getTickerSourceArticles(allArticles);

  for (const article of briefings) {
    const tmp = document.createElement('template');
    tmp.innerHTML = article.html || '';
    const rows = tmp.content.querySelectorAll('tr');
    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td')).map(td => td.textContent.trim());
      if (cells.length < 2) continue;
      for (const t of MARKET_TICKER_TARGETS) {
        if (found[t.key]) continue;
        if (t.re.test(cells[0])) {
          const val = cells[1].split('/')[0].trim();
          const chg = (cells[2] || '').split('/')[0].trim();
          if (val && val !== '—') {
            found[t.key] = { label: t.label, val, chg, articleId: article.id };
          }
        }
      }
    }
    if (Object.keys(found).length >= MARKET_TICKER_TARGETS.length) break;
  }

  return MARKET_TICKER_TARGETS.map(t => found[t.key]).filter(Boolean);
}
