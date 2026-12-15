/**
 * @fileoverview Regression tests for Issue #2 (title-lexicographic sort) and
 * Issue #3 (lazy-loaded data/index.json: body search, initial ticker, trend tags).
 * Run with: node --test tests/lazy-sort.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  compareArticlesAsc,
  compareArticlesDesc,
  ensureAllMonthChunksLoaded,
  ensureMonthChunkLoaded,
  ensureTickerSourcesLoaded,
  extractLatestMarketTickers,
  getFilteredArticles,
  getTickerSourceArticles,
  getUnloadedMonthKeys,
  normalizeArticle,
  resetChunkCache
} from '../js/data.js';
import { state } from '../js/state.js';
import { renderTrendBar } from '../js/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const NON_ISO_TITLE = '2026\u5e7412\u670810\u65e5 \u671d\u306e\u30de\u30fc\u30b1\u30c3\u30c8\u30d6\u30ea\u30fc\u30d5\u30a3\u30f3\u30b0';

function makeAppState(allArticles) {
  return {
    allArticles,
    currentSection: 'all',
    currentCategory: 'all',
    selectedTag: null,
    filterUnreadOnly: false,
    filterBookmarkedOnly: false,
    readIds: new Set(),
    bookmarkIds: new Set()
  };
}

/** Light index records as served by data/index.json: no html / plainText / summary. */
function lightIndex() {
  return [
    { id: 'art_nov', title: '2026-11-30_0900_nov briefing', date: '2026-11-30', updated: '2026-11-30 09:00', section: 'briefing', category: 'x', tags: [], month: '2026-11' },
    { id: 'art_old', title: NON_ISO_TITLE, date: '2026-12-10', updated: '2026-12-10 08:43', section: 'briefing', category: 'x', tags: [], month: '2026-12' },
    { id: 'art_new', title: '2026-12-13_1900_evening briefing', date: '2026-12-13', updated: '2026-12-13 19:00', section: 'briefing', category: 'x', tags: [], month: '2026-12' }
  ];
}

const TABLE = (val, chg) =>
  '<table><tr><td>S&P 500</td><td>' + val + '</td><td>' + chg + '</td></tr></table>';

const CHUNKS = {
  '2026-12': [
    { id: 'art_new', title: '2026-12-13_1900_evening briefing', date: '2026-12-13', updated: '2026-12-13 19:00', section: 'briefing', category: 'x', tags: [], month: '2026-12', plainText: 'FOMC preview and BTC flows', html: TABLE('6,000 / x', '+1.0%') },
    { id: 'art_old', title: NON_ISO_TITLE, date: '2026-12-10', updated: '2026-12-10 08:43', section: 'briefing', category: 'x', tags: [], month: '2026-12', plainText: 'older note', html: TABLE('5,000 / x', '-0.5%') }
  ],
  '2026-11': [
    { id: 'art_nov', title: '2026-11-30_0900_nov briefing', date: '2026-11-30', updated: '2026-11-30 09:00', section: 'briefing', category: 'x', tags: [], month: '2026-11', plainText: 'unique-keyword-xyz appears only in the November body', html: '<p>nov</p>' }
  ]
};

function installFetchMock(calls, chunks = CHUNKS) {
  globalThis.fetch = async url => {
    const m = String(url).match(/^posts\/(\d{4}-\d{2})\.json/);
    calls.push(String(url));
    if (!m || !chunks[m[1]]) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => structuredClone(chunks[m[1]]) };
  };
}

/** Minimal inert <template> stand-in that understands table rows (enough for extractLatestMarketTickers). */
function installTemplateDocument(extra = {}) {
  globalThis.document = {
    createElement() {
      return {
        _html: '',
        set innerHTML(v) { this._html = String(v); },
        get innerHTML() { return this._html; },
        get content() {
          const html = this._html;
          return {
            querySelectorAll(sel) {
              if (sel !== 'tr') return [];
              return [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(rm => ({
                querySelectorAll() {
                  return [...rm[1].matchAll(/<td>(.*?)<\/td>/g)].map(cm => ({
                    textContent: cm[1].replace(/&amp;/g, '&')
                  }));
                }
              }));
            }
          };
        }
      };
    },
    getElementById: () => null,
    ...extra
  };
}

test('Issue #2: compareArticlesDesc orders by date, not by title (non-ISO titles are not pinned first)', () => {
  const sorted = lightIndex().map(normalizeArticle).sort(compareArticlesDesc);
  assert.deepEqual(sorted.map(a => a.id), ['art_new', 'art_old', 'art_nov']);

  // Old behaviour (title lexicographic) pinned the non-ISO title first:
  const legacy = lightIndex().map(normalizeArticle).sort((a, b) => b.title.localeCompare(a.title));
  assert.equal(legacy[0].id, 'art_old');
});

test('Issue #2: same-day articles sort by updated desc, ascending comparator is the exact reverse, invalid dates last', () => {
  const a = { id: 'a', title: 'x', date: '2026-12-13', updated: '2026-12-13 08:00' };
  const b = { id: 'b', title: 'y', date: '2026-12-13', updated: '2026-12-13 19:00' };
  const bad = { id: 'c', title: 'z', date: '\u65e5\u4ed8\u4e0d\u660e', updated: '2027-01-01 00:00' };
  assert.deepEqual([a, bad, b].sort(compareArticlesDesc).map(x => x.id), ['b', 'a', 'c']);
  assert.deepEqual([b, bad, a].sort(compareArticlesAsc).map(x => x.id), ['c', 'a', 'b']);
  assert.equal(compareArticlesDesc(a, a), 0);
});

test('Issue #2: real data/index.json has non-increasing dates and contiguous date groups after sorting', () => {
  const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'index.json'), 'utf8'));
  const sorted = idx.articles.map(normalizeArticle).sort(compareArticlesDesc);
  const dates = sorted.map(a => a.date);
  for (let i = 1; i < dates.length; i++) {
    assert.ok(dates[i - 1] >= dates[i], 'date order broken at ' + i + ': ' + dates[i - 1] + ' < ' + dates[i]);
  }
  let groups = 0;
  let last = null;
  for (const d of dates) { if (d !== last) { groups++; last = d; } }
  assert.equal(groups, new Set(dates).size, 'a date appears in more than one group');
  assert.equal(sorted[0].date, [...dates].sort().reverse()[0]);
});

test('Issue #2: merging a lazily loaded chunk keeps newest-first order', async () => {
  const originalFetch = globalThis.fetch;
  resetChunkCache();
  try {
    const calls = [];
    installFetchMock(calls, {
      '2026-12': [
        ...CHUNKS['2026-12'],
        { id: 'art_extra', title: '2026-12-14_0800_extra', date: '2026-12-14', updated: '2026-12-14 08:00', section: 'briefing', category: 'x', tags: [], month: '2026-12', plainText: 'extra', html: '<p>x</p>' }
      ]
    });
    const arts = lightIndex().map(normalizeArticle).sort(compareArticlesDesc);
    assert.equal(await ensureMonthChunkLoaded('2026-12', arts), true);
    assert.deepEqual(arts.map(a => a.id), ['art_extra', 'art_new', 'art_old', 'art_nov']);
  } finally {
    globalThis.fetch = originalFetch;
    resetChunkCache();
  }
});

test('Issue #3: body search finds text that only exists in not-yet-loaded monthly chunks', async () => {
  const originalFetch = globalThis.fetch;
  resetChunkCache();
  try {
    const calls = [];
    installFetchMock(calls);
    const arts = lightIndex().map(normalizeArticle).sort(compareArticlesDesc);
    const q = 'unique-keyword-xyz';

    assert.equal(getFilteredArticles(makeAppState(arts), q).length, 0, 'light index cannot match body text');
    assert.deepEqual(getUnloadedMonthKeys(arts), ['2026-12', '2026-11']);

    assert.equal(await ensureAllMonthChunksLoaded(arts), true);
    assert.deepEqual(getUnloadedMonthKeys(arts), []);
    assert.deepEqual(getFilteredArticles(makeAppState(arts), q).map(a => a.id), ['art_nov']);

    const before = calls.length;
    assert.equal(await ensureAllMonthChunksLoaded(arts), true);
    assert.equal(calls.length, before, 'already loaded months must not be fetched again');
  } finally {
    globalThis.fetch = originalFetch;
    resetChunkCache();
  }
});

test('Issue #3: initial ticker is built from the newest briefing after only its month chunk is loaded', async () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = globalThis.document;
  resetChunkCache();
  try {
    const calls = [];
    installFetchMock(calls);
    installTemplateDocument();
    const arts = lightIndex().map(normalizeArticle).sort(compareArticlesDesc);

    assert.deepEqual(extractLatestMarketTickers(arts), [], 'no bodies yet, so no ticker');
    assert.equal(getTickerSourceArticles(arts).length, 3);

    // Limit ticker sources to the December briefings to prove only needed chunks are fetched.
    const dec = arts.filter(a => a.month === '2026-12');
    assert.equal(await ensureTickerSourcesLoaded(dec), true);
    assert.ok(calls.every(u => u.startsWith('posts/2026-12.json')), 'only the 2026-12 chunk is fetched');

    const tickers = extractLatestMarketTickers(dec);
    assert.equal(tickers.length, 1);
    assert.equal(tickers[0].val, '6,000');
    assert.equal(tickers[0].articleId, 'art_new', 'newest article wins over the non-ISO-titled older one');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.document = originalDocument;
    resetChunkCache();
  }
});

test('Issue #3: trend tags re-render with auto-extracted tags once chunks are merged', async () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = globalThis.document;
  const originalArticles = state.allArticles;
  resetChunkCache();
  try {
    const calls = [];
    installFetchMock(calls);
    const bar = { hidden: false, innerHTML: '' };
    installTemplateDocument({ getElementById: id => (id === 'trend-bar' ? bar : null) });

    state.allArticles = lightIndex().map(normalizeArticle).sort(compareArticlesDesc);
    renderTrendBar();
    assert.equal(bar.hidden, true, 'light index has no tags, so the bar is hidden');

    await ensureTickerSourcesLoaded(state.allArticles);
    renderTrendBar();
    assert.equal(bar.hidden, false);
    assert.ok(bar.innerHTML.includes('data-tag="FOMC"'), 'auto tag from plainText must appear after chunk load');
    assert.ok(bar.innerHTML.includes('data-tag="BTC"'));
  } finally {
    state.allArticles = originalArticles;
    globalThis.fetch = originalFetch;
    globalThis.document = originalDocument;
    resetChunkCache();
  }
});
