/**
 * @fileoverview Zero-dependency security & regression test suite (Node.js 18+).
 * Run with: node --test tests/security.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  ALLOWED_TAGS,
  DROP_SUBTREE_TAGS,
  escapeHtml,
  isValidMonthKey,
  sanitizeHref
} from '../js/sanitize.js';
import {
  ensureMonthChunkLoaded,
  extractValidMonthKeys,
  fetchArticlesData,
  fetchMarketRegimeDaily,
  formatDisplayTitle,
  getFilteredArticles,
  normalizeArticle,
  resetChunkCache,
  validateMarketRegimeDaily
} from '../js/data.js';
import {
  state,
  toggleRead,
  toggleSelectedTag
} from '../js/state.js';
import {
  buildArticleBriefCardHtml,
  buildToc,
  renderRegimeBlock
} from '../js/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('escapeHtml escapes all 5 critical HTML characters', () => {
  assert.equal(
    escapeHtml(`<a href="x" title='y'>&`),
    '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;'
  );
});

test('sanitizeHref allows only http, https, and safe #fragments', () => {
  assert.equal(sanitizeHref('https://example.com/news?a=1'), 'https://example.com/news?a=1');
  assert.equal(sanitizeHref('http://example.com/path'), 'http://example.com/path');
  assert.equal(sanitizeHref('#sec-1'), '#sec-1');

  assert.equal(sanitizeHref('javascript:alert(1)'), null);
  assert.equal(sanitizeHref('  JaVaScRiPt:alert(1)'), null);
  assert.equal(sanitizeHref('java\x00script:alert(1)'), null);
  assert.equal(sanitizeHref('data:text/html,test'), null);
  assert.equal(sanitizeHref('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeHref('//evil.example/x'), null);
  assert.equal(sanitizeHref('#bad"attr'), null);
});

test('isValidMonthKey & extractValidMonthKeys support GAS v2 objects and block traversal', () => {
  assert.equal(isValidMonthKey('2026-12'), true);
  assert.equal(isValidMonthKey('2026-01'), true);
  assert.equal(isValidMonthKey('2026-00'), false);
  assert.equal(isValidMonthKey('../secret'), false);

  const v2Months = [
    { month: '2026-12', count: 10, file: 'posts/2026-12.json' },
    { month: '../evil', count: 1, file: 'posts/../evil.json' },
    { month: '2026-11', count: 8, file: 'posts/2026-11.json' }
  ];
  assert.deepEqual(extractValidMonthKeys(v2Months), ['2026-12', '2026-11']);
  assert.deepEqual(extractValidMonthKeys(['2026-12', 'unknown', '2026-10']), ['2026-12', '2026-10']);
});

test('sanitizer allowlist & drop-subtree sets enforce strict separation', () => {
  for (const dangerous of ['SCRIPT', 'STYLE', 'IFRAME', 'SVG', 'MATH', 'BASE', 'FORM', 'TEMPLATE']) {
    assert.equal(ALLOWED_TAGS.has(dangerous), false, `${dangerous} must not be allowed`);
    assert.equal(DROP_SUBTREE_TAGS.has(dangerous), true, `${dangerous} must drop entire subtree`);
  }
  for (const safe of ['H1', 'H2', 'H5', 'H6', 'P', 'UL', 'LI', 'TABLE', 'TR', 'TD', 'A', 'STRONG', 'CODE']) {
    assert.equal(ALLOWED_TAGS.has(safe), true, `${safe} should be allowed`);
  }
});

test('normalizeArticle & formatDisplayTitle handle normal, smartmoney, and template metadata', () => {
  const art = normalizeArticle({
    id: 'art_0123456789abcdef',
    title: '2026-12-08_2100_クリプト見解ダイジェスト',
    plainText: 'BTC と ETH の動向'
  });
  assert.equal(art.section, 'digest');
  assert.equal(art.category, 'ダイジェスト');
  assert.equal(art.date, '2026-12-08');
  assert.equal(art.month, '2026-12');
  assert.deepEqual(art.tags, ['BTC', 'ETH']);
  assert.equal(art.regimeTag, '');
  assert.deepEqual(art.headlines, []);
  assert.deepEqual(art.watchAssets, []);
  assert.deepEqual(art.upcomingEvents, []);
  assert.equal(formatDisplayTitle(art.title), '21:00 クリプト見解ダイジェスト');

  const smArt = normalizeArticle({
    id: 'art_sm1',
    title: '2026-12-10_2000_SmartMoney暗号資産プロ考察',
    section: 'smartmoney',
    regimeTag: 'Risk-On',
    headlines: ['Line 1', 'Line 2', 'Line 3', 'Line 4 dropped'],
    watchAssets: ['BTC', 'ETH', 'SOL'],
    upcomingEvents: ['21:30 JST 米CPI']
  });
  assert.equal(smArt.section, 'digest');
  assert.equal(smArt.category, 'プロ考察');
  assert.equal(smArt.regimeTag, 'Risk-On');
  assert.deepEqual(smArt.headlines, ['Line 1', 'Line 2', 'Line 3']);
  assert.deepEqual(smArt.watchAssets, ['BTC', 'ETH', 'SOL']);
  assert.deepEqual(smArt.upcomingEvents, ['21:30 JST 米CPI']);
});

test('Category x Tag x Keyword AND filtering and toggleSelectedTag work together', () => {
  const savedState = {
    allArticles: state.allArticles,
    currentSection: state.currentSection,
    currentCategory: state.currentCategory,
    selectedTag: state.selectedTag,
    filterUnreadOnly: state.filterUnreadOnly,
    filterBookmarkedOnly: state.filterBookmarkedOnly
  };

  try {
    state.allArticles = [
      normalizeArticle({
        id: 'a1',
        title: '2026-12-12_0800_朝ブリーフィング',
        category: '朝',
        tags: ['BTC', 'FOMC'],
        watchAssets: ['NVDA'],
        plainText: '金利上昇と半導体セクターの動向'
      }),
      normalizeArticle({
        id: 'a2',
        title: '2026-12-12_1200_昼ブリーフィング',
        category: '昼',
        tags: ['BTC', '日経平均'],
        plainText: '半導体セクターの反発'
      }),
      normalizeArticle({
        id: 'a3',
        title: '2026-12-12_0800_朝ブリーフィング_ETH',
        category: '朝',
        tags: ['ETH'],
        plainText: 'レイヤー2とDeFiの動向'
      }),
      normalizeArticle({
        id: 'a4',
        title: '2026-12-12_0800_朝ブリーフィング_半導体ETH',
        category: '朝',
        tags: ['ETH'],
        plainText: '半導体関連とETHの分析'
      })
    ];

    state.currentSection = 'all';
    state.currentCategory = '朝';
    state.selectedTag = null;
    state.filterUnreadOnly = false;
    state.filterBookmarkedOnly = false;

    // Category = '朝' AND Tag = 'BTC' AND Keyword = '半導体'
    assert.equal(toggleSelectedTag('BTC'), 'BTC');
    const res1 = getFilteredArticles(state, '半導体');
    assert.deepEqual(res1.map(a => a.id), ['a1']);

    // Re-click same tag clears selectedTag -> returns all '朝' matching '半導体'
    assert.equal(toggleSelectedTag('BTC'), null);
    const res2 = getFilteredArticles(state, '半導体');
    assert.deepEqual(res2.map(a => a.id), ['a1', 'a4']);

    // watchAssets also matches selectedTag
    state.currentCategory = 'all';
    toggleSelectedTag('NVDA');
    assert.deepEqual(getFilteredArticles(state, '').map(a => a.id), ['a1']);
  } finally {
    Object.assign(state, savedState);
  }
});

test('fetchArticlesData prioritizes data/index.json and falls back gracefully, ensureMonthChunkLoaded validates month', async () => {
  const originalFetch = globalThis.fetch;
  resetChunkCache();

  try {
    // 1. data/index.json priority
    globalThis.fetch = async url => {
      if (String(url).startsWith('data/index.json')) {
        return {
          ok: true,
          json: async () => ({
            version: 1,
            articles: [{ id: 'art_1', title: '2026-12-12_0800_朝ブリーフィング', month: '2026-12' }]
          })
        };
      }
      throw new Error('Unexpected fetch: ' + url);
    };
    const light = await fetchArticlesData();
    assert.equal(light.length, 1);
    assert.equal(light[0].id, 'art_1');

    // 2. Lazy chunk loading rejects invalid month key
    const articles = light.map(normalizeArticle);
    assert.equal(await ensureMonthChunkLoaded('../evil', articles), false);

    // 3. Lazy chunk loading fetches valid month and hydrates body
    globalThis.fetch = async (url, init) => {
      // Stable cache key (no ?v=Date.now() buster); freshness comes from ETag revalidation.
      assert.equal(String(url), 'posts/2026-12.json');
      assert.equal(init?.cache, 'no-cache');
      return {
        ok: true,
        json: async () => [
          {
            id: 'art_1',
            title: '2026-12-12_0800_朝ブリーフィング',
            date: '2026-12-12',
            plainText: '本文テキスト',
            html: '<h2>見出し</h2><p>本文</p>'
          }
        ]
      };
    };
    assert.equal(await ensureMonthChunkLoaded('2026-12', articles), true);
    assert.equal(articles[0].bodyLoaded, true);
    assert.equal(articles[0].html, '<h2>見出し</h2><p>本文</p>');

    // 4. Fallback to posts/index.json -> posts/articles.json when data/index.json is 404
    resetChunkCache();
    globalThis.fetch = async url => {
      const s = String(url);
      if (s.startsWith('data/index.json')) return { ok: false, status: 404 };
      if (s.startsWith('posts/index.json')) return { ok: false, status: 404 };
      if (s.startsWith('posts/articles.json')) {
        return { ok: true, json: async () => [{ id: 'legacy_1', title: 'Legacy' }] };
      }
      return { ok: false, status: 404 };
    };
    const fallback = await fetchArticlesData();
    assert.equal(fallback[0].id, 'legacy_1');
  } finally {
    globalThis.fetch = originalFetch;
    resetChunkCache();
  }
});

test('fetchMarketRegimeDaily & renderRegimeBlock are Fail-Soft and XSS-safe', async () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = globalThis.document;

  try {
    // 404 returns null silently
    globalThis.fetch = async () => ({ ok: false, status: 404 });
    assert.equal(await fetchMarketRegimeDaily(), null);

    // Network failure returns null silently
    globalThis.fetch = async () => {
      throw new Error('Network offline');
    };
    assert.equal(await fetchMarketRegimeDaily(), null);

    // Invalid schemas return null
    assert.equal(validateMarketRegimeDaily(null), null);
    assert.equal(validateMarketRegimeDaily([]), null);
    assert.equal(validateMarketRegimeDaily({}), null);
    assert.equal(validateMarketRegimeDaily({ unknownField: 123 }), null);

    // Valid schema passes
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({
        date: '2026-12-12',
        regimeTag: 'Risk-On<script>alert(1)</script>',
        coinbasePremium: '+0.04%',
        deribit25dSkew: '-2.1%',
        fundingRates: { BTC: '0.01%', ETH: '0.008%' }
      })
    });
    const valid = await fetchMarketRegimeDaily();
    assert.ok(valid);

    // Mock minimal document for renderRegimeBlock
    const bannerEl = { hidden: true, innerHTML: '', textContent: '' };
    globalThis.document = {
      getElementById: id => (id === 'regime-banner' ? bannerEl : null)
    };

    renderRegimeBlock(null);
    assert.equal(bannerEl.hidden, true);

    renderRegimeBlock(valid);
    assert.equal(bannerEl.hidden, false);
    assert.doesNotMatch(bannerEl.innerHTML, /<script>/i);
    assert.match(bannerEl.innerHTML, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(bannerEl.innerHTML, /Coinbase Premium/);
    assert.match(bannerEl.innerHTML, /Deribit 25d Skew/);
    assert.match(bannerEl.innerHTML, /主要FR/);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.document = originalDocument;
  }
});

test('toggleRead toggles localStorage read status without external calls', () => {
  const originalStorage = globalThis.localStorage;
  const savedRead = new Set(state.readIds);
  const store = new Map();

  try {
    globalThis.localStorage = {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    };
    state.readIds.clear();

    assert.equal(toggleRead('art_test_1'), true);
    assert.equal(state.readIds.has('art_test_1'), true);
    assert.equal(toggleRead('art_test_1'), false);
    assert.equal(state.readIds.has('art_test_1'), false);
    assert.ok(store.has('mna_read_ids'));
  } finally {
    globalThis.localStorage = originalStorage;
    state.readIds.clear();
    for (const id of savedRead) state.readIds.add(id);
  }
});

test('buildToc creates native <details> collapsible TOC when h2 >= 2 and closes on mobile', () => {
  const originalWindow = globalThis.window;

  function makeMockNode(tagName) {
    const node = {
      tagName: tagName.toUpperCase(),
      className: '',
      id: '',
      textContent: '',
      href: '',
      open: false,
      children: [],
      attributes: new Map(),
      nextSibling: null,
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      setAttribute(k, v) {
        this.attributes.set(k, String(v));
      },
      addEventListener() {}
    };
    return node;
  }

  const mockDoc = {
    createElement: tag => makeMockNode(tag)
  };

  function makeArticleEl(h2Count) {
    const headings = Array.from({ length: h2Count }, (_, i) => {
      const h = makeMockNode('h2');
      h.textContent = `Section ${i + 1}`;
      return h;
    });
    const inserted = [];
    return {
      inserted,
      querySelectorAll: sel => (sel === 'h2' ? headings : []),
      querySelector: () => null,
      appendChild(el) {
        inserted.push(el);
        return el;
      },
      insertBefore(el) {
        inserted.push(el);
        return el;
      }
    };
  }

  try {
    // Less than 2 headings -> no TOC
    assert.equal(buildToc(makeArticleEl(1), mockDoc), null);

    // 2 headings on mobile -> closed <details>
    globalThis.window = { innerWidth: 390 };
    const mobileToc = buildToc(makeArticleEl(2), mockDoc);
    assert.ok(mobileToc);
    assert.equal(mobileToc.tagName, 'DETAILS');
    assert.equal(mobileToc.className, 'article-toc');
    assert.equal(mobileToc.open, false);
    assert.equal(mobileToc.children[0].tagName, 'SUMMARY');

    // 2 headings on desktop -> open <details>
    globalThis.window = { innerWidth: 1280 };
    const desktopToc = buildToc(makeArticleEl(2), mockDoc);
    assert.equal(desktopToc.open, true);
  } finally {
    globalThis.window = originalWindow;
  }
});

test('buildArticleBriefCardHtml returns empty for legacy articles and escapes metadata', () => {
  assert.equal(buildArticleBriefCardHtml({ regimeTag: '', headlines: [], watchAssets: [], upcomingEvents: [] }), '');

  const cardHtml = buildArticleBriefCardHtml({
    regimeTag: 'Panic<img src=x onerror=alert(1)>',
    headlines: ['H1 <b>bold</b>'],
    watchAssets: ['BTC'],
    upcomingEvents: ['22:30 JST FOMC']
  });
  assert.match(cardHtml, /class="article-brief-card"/);
  assert.doesNotMatch(cardHtml, /<img\b/i);
  assert.match(cardHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(cardHtml, /&lt;b&gt;bold&lt;\/b&gt;/);
  assert.match(cardHtml, /22:30 JST FOMC/);
});

test('index.html enforces strict CSP, regime-banner placement, mobile mini-nav, and style.css mobile rules', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /style-src 'self'/);
  assert.match(html, /connect-src 'self'/);
  assert.match(html, /base-uri 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval|\bonclick=/i);
  assert.match(html, /<meta name="referrer" content="strict-origin-when-cross-origin" \/>/);
  assert.match(html, /<script type="module" src="js\/main\.js"><\/script>/);

  assert.match(
    html,
    /<div class="ticker-bar" id="ticker-bar"[^>]*><\/div>\s*<section id="regime-banner" class="regime-banner" hidden aria-label="日次相場レジーム"><\/section>/
  );
  assert.match(html, /id="mobile-mini-nav"/);
  assert.match(html, /data-mobile-action="list"/);
  assert.match(html, /data-mobile-action="reader"/);
  assert.match(html, /data-mobile-action="top"/);

  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.match(css, /@media\s*\(\s*max-width:\s*840px\s*\)/);
  assert.match(css, /\.mobile-mini-nav/);
  assert.match(css, /\.regime-banner/);
});

test('.gitignore excludes backups, GAS scripts, and zip archives', () => {
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  for (const pattern of ['gas-sync/', '_backup_*/', '*.gs', '*.zip']) {
    assert.ok(gi.includes(pattern), `.gitignore must include ${pattern}`);
  }
});

test('GAS DriveCollector.gs & MarkdownConverter.gs enforce security invariants, smartmoney, data/index.json, and protected paths', () => {
  const dcPath = path.join(ROOT, 'gas-sync/DriveCollector.gs');
  const mcPath = path.join(ROOT, 'gas-sync/MarkdownConverter.gs');
  if (!fs.existsSync(dcPath) || !fs.existsSync(mcPath)) return;

  const dcCode = fs.readFileSync(dcPath, 'utf8');
  const dcNoComments = dcCode.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(dcNoComments, /\bdata\.html\b/, 'Raw data.html passthrough must not be used');
  assert.match(dcNoComments, /Object\.create\(null\)/, 'Maps must avoid prototype collisions');
  assert.match(dcNoComments, /generateArticleId_/, 'Must hash IDs instead of leaking Drive File IDs');

  const mcCode = fs.readFileSync(mcPath, 'utf8');

  const mockJsonFiles = [
    {
      name: '2026-12-12_2000_SmartMoney.json',
      mime: 'application/json',
      updated: new Date('2026-12-12T11:00:00Z'),
      payload: {
        title: '2026-12-12_2000_暗号資産プロ考察',
        section: 'smartmoney',
        date: '2026-12-12',
        tags: ['BTC', 'ETH'],
        regimeTag: 'Event-Driven\u0000',
        headlines: ['H1', 'H2', 'H3', 'H4_over_limit'],
        watchAssets: ['BTC', 'SOL'],
        upcomingEvents: ['22:30 JST CPI'],
        markdown: '## 考察\n\nテスト本文',
        html: '<script>evil()</script>'
      }
    },
    {
      name: 'raw-html-only.json',
      mime: 'application/json',
      updated: new Date('2026-12-12T10:00:00Z'),
      payload: {
        title: 'ShouldBeSkipped',
        html: '<p>raw only</p>'
      }
    }
  ];

  function makeIter(arr) {
    let idx = 0;
    return {
      hasNext: () => idx < arr.length,
      next: () => arr[idx++]
    };
  }

  const sandbox = {
    ARCHIVE_FOLDER_ID: 'folder_123',
    MAX_PLAIN_TEXT_LENGTH: 10000,
    DOC_CACHE_MAX_LEN: 50000,
    DOC_CACHE_TTL_SEC: 3600,
    MimeType: { GOOGLE_DOCS: 'application/vnd.google-apps.document' },
    Logger: { log: () => {} },
    CacheService: { getScriptCache: () => ({ get: () => null, put: () => {} }) },
    ScriptApp: { getOAuthToken: () => 'tok' },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str)).digest()),
      formatDate: () => '2026-12-12 20:00'
    },
    DriveApp: {
      getFolderById: () => ({
        getFiles: () =>
          makeIter(
            mockJsonFiles.map(f => ({
              getMimeType: () => f.mime,
              getName: () => f.name,
              getLastUpdated: () => f.updated,
              getBlob: () => ({ getDataAsString: () => JSON.stringify(f.payload) })
            }))
          ),
        getFilesByType: () => makeIter([])
      })
    }
  };

  vm.runInNewContext(mcCode + '\n' + dcCode, sandbox);

  const rendered = sandbox.convertMarkdownToHtml(
    '## 見出し\n\n- [安全なリンク](https://example.com) と [危険なリンク](javascript:alert(1))\n- テキスト中の \u0000LINK0\u0000 と <b>生タグ</b>'
  );
  assert.match(rendered, /<h2>見出し<\/h2>/);
  assert.match(rendered, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">安全なリンク<\/a>/);
  assert.doesNotMatch(rendered, /<a\b[^>]*href="javascript:/i);
  assert.match(rendered, /&lt;b&gt;生タグ&lt;\/b&gt;/);
  assert.doesNotMatch(rendered, /\u0000/);

  // Smartmoney classification
  assert.equal(sandbox.classifyArticle('2026-12-12_2000_SmartMoney').section, 'digest');
  assert.equal(sandbox.classifyArticle('2026-12-12_2000_SmartMoney').category, 'プロ考察');

  const out = sandbox.buildMonthlyPostFiles('2026-12-12 20:00');
  assert.equal(out.totalArticles, 1);
  assert.equal(out.deletePaths.includes('data/market_regime_daily.json'), false);

  const monthFile = out.files.find(f => f.path === 'posts/2026-12.json');
  const postsIndexFile = out.files.find(f => f.path === 'posts/index.json');
  const lightIndexFile = out.files.find(f => f.path === 'data/index.json');
  assert.ok(monthFile && postsIndexFile && lightIndexFile);

  const monthEntries = JSON.parse(monthFile.content);
  assert.equal(monthEntries[0].section, 'digest');
  assert.equal(monthEntries[0].category, 'プロ考察');
  assert.equal(monthEntries[0].regimeTag, 'Event-Driven');
  assert.deepEqual(monthEntries[0].headlines, ['H1', 'H2', 'H3']);
  assert.deepEqual(monthEntries[0].watchAssets, ['BTC', 'SOL']);
  assert.deepEqual(monthEntries[0].upcomingEvents, ['22:30 JST CPI']);
  assert.doesNotMatch(monthEntries[0].html, /<script>/i);

  const lightIndex = JSON.parse(lightIndexFile.content);
  assert.equal(lightIndex.articles.length, 1);
  const lightEntry = lightIndex.articles[0];
  assert.equal('html' in lightEntry, false);
  assert.equal('plainText' in lightEntry, false);
  for (const key of ['id', 'title', 'date', 'updated', 'section', 'category', 'tags', 'watchAssets', 'regimeTag', 'headlines', 'month']) {
    assert.ok(key in lightEntry, `data/index.json entry must contain ${key}`);
  }
});
