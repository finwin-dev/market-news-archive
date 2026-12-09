/**
 * @fileoverview Article normalization, monthly JSON loading, filtering, and market ticker extraction.
 * Dependencies: ./config.js, ./state.js, ./sanitize.js
 */

import { AUTO_TAG_KEYWORDS, TICKER_TARGETS } from './config.js';
import { state } from './state.js';
import { sanitizeHtml } from './sanitize.js';

/**
 * Normalizes a raw article record with section, category, date, tags, and estimated read time.
 * @param {Object} a
 * @return {Object}
 */
export function normalizeArticle(a) {
  const title = String(a.title || '');
  const isDigest =
    a.section === 'digest' ||
    title.includes('ダイジェスト') ||
    title.includes('見解') ||
    a.category === 'ダイジェスト' ||
    a.category === '過去アーカイブ';

  const section = isDigest ? 'digest' : 'briefing';
  let category = a.category;
  if ((!category || category === '市況') && title.includes('週次')) {
    category = '週次';
  }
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
  const date = a.date || (dateMatch ? dateMatch[1] : (a.updated || '').slice(0, 10) || '日付不明');
  const summary = String(a.summary || '').trim();
  const plainText = String(a.plainText || '');
  let tags = Array.isArray(a.tags) ? a.tags.map(t => String(t).trim()).filter(Boolean) : [];

  if (!tags.length) {
    const hay = `${title} ${plainText}`;
    tags = AUTO_TAG_KEYWORDS.filter(kw => hay.includes(kw)).slice(0, 5);
  }

  const readMin = Math.max(1, Math.round((plainText.length || 500) / 500));

  return { ...a, section, category, date, summary, tags, plainText, readMin };
}

/**
 * Formats an archive filename/title for concise sidebar/header display.
 * @param {string} title
 * @return {string}
 */
export function formatDisplayTitle(title) {
  const m = String(title || '').match(/^\d{4}-\d{2}-\d{2}_(\d{2})(\d{2})_(.+)$/);
  if (m) return `${m[1]}:${m[2]} ${m[3]}`;
  return String(title || '').replace(/^\d{4}-\d{2}-\d{2}_/, '');
}

/**
 * Extracts HHMM time key from an article title for chronological daily sorting.
 * @param {string} title
 * @return {string}
 */
export function extractTimeSortKey(title) {
  const m = String(title || '').match(/\d{4}-\d{2}-\d{2}_(\d{4})/);
  return m ? m[1] : '9999';
}

async function fetchJsonNoCache(url) {
  return await fetch(url, { cache: 'no-cache' });
}

/**
 * Merges and deduplicates raw articles into state.allArticles sorted newest-first.
 * @param {Object[]} newItems
 */
export function mergeArticles(newItems) {
  const map = new Map();
  state.allArticles.forEach(a => map.set(a.id, a));
  (Array.isArray(newItems) ? newItems : []).forEach(raw => {
    const norm = normalizeArticle(raw);
    if (norm.id) map.set(norm.id, norm);
  });
  state.allArticles = Array.from(map.values());
  state.allArticles.sort((a, b) => b.title.localeCompare(a.title));
}

async function fetchMonthEntry(entry) {
  if (!entry || state.loadedMonths.has(entry.month)) return [];
  const url = entry.file || `posts/${entry.month}.json`;
  const res = await fetchJsonNoCache(url);
  if (!res.ok) return [];
  const items = await res.json();
  state.loadedMonths.add(entry.month);
  return Array.isArray(items) ? items : [];
}

/**
 * Loads posts/index.json and fetches initial recent months (falling back to posts/articles.json).
 * @return {Promise<Object[]>}
 */
export async function fetchInitialArticlesData() {
  state.availableMonths = [];
  state.loadedMonths.clear();

  try {
    const idxRes = await fetchJsonNoCache('posts/index.json');
    if (idxRes.ok) {
      const idx = await idxRes.json();
      if (idx && Array.isArray(idx.months) && idx.months.length) {
        state.availableMonths = idx.months
          .map(m =>
            typeof m === 'string'
              ? { month: m, count: null, file: `posts/${m}.json` }
              : {
                  month: String(m.month || ''),
                  count: typeof m.count === 'number' ? m.count : null,
                  file: m.file || `posts/${m.month}.json`
                }
          )
          .filter(m => m.month);

        const initialChunks = [];
        let collected = 0;
        for (const entry of state.availableMonths) {
          if (initialChunks.length >= 2 && collected >= 60) break;
          const items = await fetchMonthEntry(entry);
          initialChunks.push(...items);
          collected += items.length;
        }
        return initialChunks;
      }
    }
  } catch (_) {}

  const res = await fetchJsonNoCache('posts/articles.json');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.json();
}

/**
 * Fetches the next unloaded older month and merges it into state.allArticles.
 * @return {Promise<boolean>} True if a month was fetched.
 */
export async function loadNextOlderMonth() {
  const nextEntry = state.availableMonths.find(m => !state.loadedMonths.has(m.month));
  if (!nextEntry) return false;
  const items = await fetchMonthEntry(nextEntry);
  mergeArticles(items);
  return true;
}

/**
 * Returns articles matching the active section, category, read/bookmark flags, and search query.
 * @return {Object[]}
 */
export function getFiltered() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  return state.allArticles.filter(a => {
    const secOk = state.currentSection === 'all' || a.section === state.currentSection;
    const catOk =
      state.currentCategory === 'all' ||
      (state.currentCategory === 'ダイジェスト'
        ? a.section === 'digest' && (state.currentSection === 'all' || a.category === 'ダイジェスト')
        : a.category === state.currentCategory);
    const unreadOk = !state.filterUnreadOnly || !state.readIds.has(a.id);
    const bmOk = !state.filterBookmarkedOnly || state.bookmarkIds.has(a.id);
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
 * Extracts latest market values from recent sanitized briefing tables.
 * @return {Array<{label: string, val: string, chg: string, articleId: string}>}
 */
export function extractLatestMarketTickers() {
  const found = {};
  const briefings = state.allArticles.filter(a => a.section === 'briefing').slice(0, 10);

  for (const article of briefings) {
    const tmp = document.createElement('template');
    tmp.innerHTML = sanitizeHtml(article.html || '');
    const rows = tmp.content.querySelectorAll('tr');
    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td')).map(td => td.textContent.trim());
      if (cells.length < 2) continue;
      for (const t of TICKER_TARGETS) {
        if (found[t.key]) continue;
        if (t.re.test(cells[0]) && (!t.excludeRe || !t.excludeRe.test(cells[0]))) {
          const val = cells[1].split(/\s+\/\s+/)[0].trim();
          const chg = (cells[2] || '').split(/\s+\/\s+/)[0].trim();
          if (val && val !== '—') {
            found[t.key] = { label: t.label, val, chg, articleId: article.id };
          }
        }
      }
    }
    if (Object.keys(found).length >= TICKER_TARGETS.length) break;
  }

  return TICKER_TARGETS.map(t => found[t.key]).filter(Boolean);
}

/**
 * Determines CSS direction class ('up' | 'down' | '') from the first explicit sign in change text.
 * @param {string} chg
 * @return {string}
 */
export function detectTickerDirection(chg) {
  const s = String(chg || '').trim();
  if (!s || s.includes('±') || /^[—\-]+$/.test(s)) return '';
  const m = s.match(/[+＋\-−▼]/);
  if (!m) return '';
  return /[+＋]/.test(m[0]) ? 'up' : 'down';
}
