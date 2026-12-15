/**
 * @fileoverview Tests for monthly chunk fetching behaviour used by body search:
 * stable cache key (no ?v=Date.now()), ETag revalidation, bounded concurrency,
 * request de-duplication and failure cooldown. (Issue #3 behaviour stays covered by lazy-sort.test.mjs.)
 * Run with: node --test tests/chunk-fetch.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHUNK_FETCH_CONCURRENCY,
  CHUNK_RETRY_COOLDOWN_MS,
  ensureAllMonthChunksLoaded,
  ensureMonthChunkLoaded,
  fetchArticlesData,
  fetchMarketRegimeDaily,
  getUnloadedMonthKeys,
  normalizeArticle,
  resetChunkCache
} from '../js/data.js';

const MONTHS = ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08'];

function lightArticles() {
  return MONTHS.map(m => normalizeArticle({
    id: 'art_' + m,
    title: m + '-01_0900_briefing',
    date: m + '-01',
    updated: m + '-01 09:00',
    section: 'briefing',
    category: '朝',
    month: m
  }));
}

function chunkFor(month) {
  return [{
    id: 'art_' + month,
    title: month + '-01_0900_briefing',
    date: month + '-01',
    updated: month + '-01 09:00',
    section: 'briefing',
    category: '朝',
    plainText: 'body of ' + month,
    html: '<p>body of ' + month + '</p>'
  }];
}

/** Installs a fetch mock that records calls and tracks the peak number of simultaneous requests. */
function installFetch({ failMonths = new Set(), delayMs = 5 } = {}) {
  const calls = [];
  const stats = { active: 0, peak: 0 };
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, init });
    stats.active += 1;
    stats.peak = Math.max(stats.peak, stats.active);
    await new Promise(r => setTimeout(r, delayMs));
    stats.active -= 1;
    const m = /^posts\/(\d{4}-\d{2})\.json$/.exec(u);
    if (m) {
      if (failMonths.has(m[1])) return { ok: false, status: 404 };
      return { ok: true, json: async () => chunkFor(m[1]) };
    }
    return { ok: false, status: 404 };
  };
  return { calls, stats };
}

async function withFetch(fn) {
  const originalFetch = globalThis.fetch;
  resetChunkCache();
  try {
    await fn();
  } finally {
    globalThis.fetch = originalFetch;
    resetChunkCache();
  }
}

test('fetches use a stable URL (no ?v= buster) and always revalidate via cache:no-cache', async () => {
  await withFetch(async () => {
    const { calls } = installFetch();
    await fetchArticlesData().catch(() => {});
    await fetchMarketRegimeDaily();
    await ensureMonthChunkLoaded('2026-12', lightArticles());
    assert.ok(calls.length >= 4);
    for (const { url, init } of calls) {
      assert.doesNotMatch(url, /[?&]v=|\?/, 'stable cache key expected: ' + url);
      assert.equal(init?.cache, 'no-cache', 'must revalidate with ETag: ' + url);
    }
  });
});

test('search-style load of all unloaded months never exceeds the concurrency limit and goes newest first', async () => {
  await withFetch(async () => {
    const { calls, stats } = installFetch();
    const articles = lightArticles();
    const loadedOrder = [];
    const ok = await ensureAllMonthChunksLoaded(articles, { onChunkLoaded: m => loadedOrder.push(m) });
    assert.equal(ok, true);
    assert.equal(calls.length, MONTHS.length);
    assert.ok(stats.peak <= CHUNK_FETCH_CONCURRENCY, 'peak ' + stats.peak + ' > ' + CHUNK_FETCH_CONCURRENCY);
    assert.ok(stats.peak >= 2, 'chunks should still load in parallel');
    assert.deepEqual(calls.map(c => c.url).slice(0, 2), ['posts/2026-12.json', 'posts/2026-11.json']);
    assert.deepEqual([...loadedOrder].sort(), [...MONTHS].sort());
    assert.deepEqual(getUnloadedMonthKeys(articles), []);
    assert.ok(articles.every(a => a.bodyLoaded && a.plainText.startsWith('body of ')), 'bodies merged (body search works)');
  });
});

test('parallel callers never fetch the same chunk twice', async () => {
  await withFetch(async () => {
    const { calls } = installFetch();
    const articles = lightArticles();
    await Promise.all([
      ensureAllMonthChunksLoaded(articles),
      ensureAllMonthChunksLoaded(articles),
      ensureMonthChunkLoaded('2026-12', articles),
      ensureMonthChunkLoaded('2026-12', articles)
    ]);
    const urls = calls.map(c => c.url);
    assert.equal(new Set(urls).size, urls.length, 'duplicate fetch: ' + urls.join(', '));
    assert.equal(urls.length, MONTHS.length);

    // Repeated searches after everything is loaded are free.
    await ensureAllMonthChunksLoaded(articles);
    assert.equal(calls.length, MONTHS.length);
  });
});

test('a failed chunk is not re-fetched on every call: cooldown, then retry', async () => {
  await withFetch(async () => {
    const { calls } = installFetch({ failMonths: new Set(['2026-11']) });
    const articles = lightArticles().filter(a => a.month === '2026-12' || a.month === '2026-11');
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    try {
      assert.equal(await ensureAllMonthChunksLoaded(articles), false);
      const afterFirst = calls.filter(c => c.url === 'posts/2026-11.json').length;
      assert.equal(afterFirst, 1);

      // Subsequent searches within the cooldown do not hit the network for the broken chunk.
      assert.equal(await ensureAllMonthChunksLoaded(articles), false);
      assert.equal(await ensureMonthChunkLoaded('2026-11', articles), false);
      assert.equal(calls.filter(c => c.url === 'posts/2026-11.json').length, 1);
      assert.equal(calls.filter(c => c.url === 'posts/2026-12.json').length, 1, 'healthy chunk loaded once');

      // After the cooldown the chunk is retried (and recovers once the server does).
      now += CHUNK_RETRY_COOLDOWN_MS + 1;
      installFetch();
      assert.equal(await ensureAllMonthChunksLoaded(articles), true);
    } finally {
      Date.now = realNow;
    }
  });
});

test('unloaded-month body search data still arrives (Issue #3 behaviour)', async () => {
  await withFetch(async () => {
    installFetch();
    const articles = lightArticles();
    assert.ok(articles.every(a => !a.plainText));
    await ensureAllMonthChunksLoaded(articles);
    assert.ok(articles.some(a => a.plainText.includes('2026-08')));
  });
});
