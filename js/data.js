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

/**
 * Normalizes a raw article JSON record into a consistent frontend shape.
 * @param {Record<string, any>} a
 */
export function normalizeArticle(a) {
  const title = String(a?.title || '');
  const isDigest =
    a?.section === 'digest' ||
    title.includes('ダイジェスト') ||
    title.includes('見解') ||
    a?.category === 'ダイジェスト' ||
    a?.category === '過去アーカイブ';

  const section = isDigest ? 'digest' : 'briefing';
  let category = a?.category;
  if (!category) {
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

  const readMin = Math.max(1, Math.round((plainText.length || 500) / 500));

  return {
    ...a,
    id: String(a?.id || title),
    title,
    section,
    category,
    date,
    summary,
    tags,
    plainText,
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
 * Fetches article data from monthly JSON bundles (posts/index.json + posts/YYYY-MM.json)
 * with strict month-key validation, falling back to legacy posts/articles.json.
 * @returns {Promise<Array<Record<string, any>>>}
 */
export async function fetchArticlesData() {
  const bust = '?v=' + Date.now();
  try {
    const idxRes = await fetch('posts/index.json' + bust);
    if (idxRes.ok) {
      const idx = await idxRes.json();
      const validMonths = extractValidMonthKeys(idx?.months);
      if (validMonths.length) {
        const chunks = await Promise.all(
          validMonths.map(m =>
            fetch(`posts/${m}.json${bust}`).then(r => (r.ok ? r.json() : [])).catch(() => [])
          )
        );
        const merged = chunks.flat();
        if (merged.length) return merged;
      }
    }
  } catch (_) {}

  const res = await fetch('posts/articles.json' + bust);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.json();
}

/**
 * Filters articles according to active UI filters and search query.
 * @param {object} appState
 * @param {string} query
 */
export function getFilteredArticles(appState, query) {
  const q = String(query || '').trim().toLowerCase();
  return appState.allArticles.filter(a => {
    const secOk = appState.currentSection === 'all' || a.section === appState.currentSection;
    const catOk =
      appState.currentCategory === 'all' ||
      (appState.currentCategory === 'ダイジェスト'
        ? a.section === 'digest' && (appState.currentSection === 'all' || a.category === 'ダイジェスト')
        : a.category === appState.currentCategory);
    const unreadOk = !appState.filterUnreadOnly || !appState.readIds.has(a.id);
    const bmOk = !appState.filterBookmarkedOnly || appState.bookmarkIds.has(a.id);
    const qOk =
      !q ||
      a.title.toLowerCase().includes(q) ||
      (a.summary || '').toLowerCase().includes(q) ||
      (a.plainText || '').toLowerCase().includes(q) ||
      (a.category || '').toLowerCase().includes(q) ||
      a.tags.some(t => t.toLowerCase().includes(q));
    return secOk && catOk && unreadOk && bmOk && qOk;
  });
}

/**
 * Extracts the latest market indicator values from recent briefing HTML tables.
 * Uses an inert <template> element so no scripts or subresources execute.
 * @param {Array<Record<string, any>>} allArticles
 */
export function extractLatestMarketTickers(allArticles) {
  const found = Object.create(null);
  const briefings = allArticles.filter(a => a.section === 'briefing').slice(0, 10);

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
