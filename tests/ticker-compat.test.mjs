/**
 * @fileoverview Issue #18 compatibility tests:
 * - extractLatestMarketTickers() with 4-column briefing tables and price notation without "$"
 *   ("94,200ドル" / "USD 94,200"), including the up/down colour class rendered by renderTickerBar().
 * - formatDisplayTitle() and sort order for the digest "YYYY-MM-DD_1230_クリプト見解ダイジェスト"
 *   and weekly "YYYY-MM-DD_1900_週次まとめ" filenames.
 * Run with: node --test tests/ticker-compat.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  compareArticlesDesc,
  extractLatestMarketTickers,
  formatDisplayTitle,
  normalizeArticle
} from '../js/data.js';
import { state } from '../js/state.js';
import { renderTickerBar } from '../js/render.js';
import { createMiniDocument, walk } from './helpers/mini-dom.mjs';

/**
 * Installs a document whose <template> uses the mini-dom parser and adds the
 * querySelectorAll('tr' | 'td') lookups that extractLatestMarketTickers() relies on.
 * Returns the ticker-bar stub used by renderTickerBar().
 */
function installDocument() {
  const mini = createMiniDocument();
  const bar = { hidden: false, innerHTML: '' };
  const collect = (root, tag) => {
    const out = [];
    walk(root, n => { if (n.nodeType === 1 && n.localName === tag) out.push(n); });
    return out;
  };
  globalThis.document = {
    createElement(tag) {
      const el = mini.createElement(tag);
      if (String(tag).toLowerCase() !== 'template') return el;
      return {
        set innerHTML(v) {
          const tpl = mini.createElement('template');
          tpl.innerHTML = String(v);
          this._content = tpl.content;
        },
        get innerHTML() { return ''; },
        get content() {
          const content = this._content;
          return {
            querySelectorAll(sel) {
              if (sel !== 'tr') return [];
              return collect(content, 'tr').map(tr => ({
                querySelectorAll(s) { return s === 'td' ? collect(tr, 'td') : []; }
              }));
            }
          };
        }
      };
    },
    getElementById: id => (id === 'ticker-bar' ? bar : null)
  };
  return bar;
}

const esc = s => s.replace(/&/g, '&amp;');

/** Builds a table in the shape GAS emits: <thead> header row of <th>, <tbody> rows of <td>. */
function table(header, rows) {
  const th = '<tr>' + header.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr>';
  const body = rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('');
  return '<table><thead>' + th + '</thead><tbody>' + body + '</tbody></table>';
}

const HEADER_4 = ['指標', '参考水準', '変化', 'ドライバー・注目節目・違和感'];

// 4th column deliberately carries the opposite sign so that a parser reading the wrong
// column (or merging columns) would flip the colour judgment.
const ROWS_YEN = [
  ['日経平均', '52,340.12円', '<strong>+1.8%</strong>', '半導体主導で続伸、-0.4%の寄り付きから切り返し'],
  ['S&amp;P 500', '7,120.55', '-0.5%', '金利上昇が重荷、前日+0.9%の反動'],
  ['USD/JPY', '157.32円', '+0.3%', '米金利高で円安、158円台の節目を意識'],
  ['米10年債', '4.812%', '-2.1bp', '入札堅調で低下、+3bpの寄りから反落'],
  ['BTC', '94,200ドル', '+1.8%', 'ETF流入継続、-1.2%のアジア時間から回復'],
  ['ETH', '3,480ドル', '-0.5%', 'BTC比で軟調、前日+2.0%から反落']
];

const ROWS_USD = [
  ['日経平均', '52,340.12', '+1.8%', '半導体主導で続伸、-0.4%の寄り付きから切り返し'],
  ['S&amp;P 500', '7,120.55', '-0.5%', '金利上昇が重荷、前日+0.9%の反動'],
  ['USD/JPY', '157.32', '+0.3%', '米金利高で円安'],
  ['米10年債', '4.812%', '-2.1bp', '入札堅調で低下'],
  ['BTC', 'USD 94,200', '+1.8%', 'ETF流入継続、-1.2%のアジア時間から回復'],
  ['ETH', 'USD 3,480', '-0.5%', 'BTC比で軟調、前日+2.0%から反落']
];

const EXPECTED = [
  { label: '日経平均', chg: '+1.8%', dir: 'up' },
  { label: 'S&P 500', chg: '-0.5%', dir: 'down' },
  { label: 'USD/JPY', chg: '+0.3%', dir: 'up' },
  { label: '米10年債', chg: '-2.1bp', dir: 'down' },
  { label: 'BTC', chg: '+1.8%', dir: 'up' },
  { label: 'ETH', chg: '-0.5%', dir: 'down' }
];

function briefing(id, html, extra = {}) {
  return normalizeArticle({
    id,
    title: '2026-12-18_1900_夕ブリーフィング',
    date: '2026-12-18',
    updated: '2026-12-18 19:00',
    section: 'briefing',
    category: '夕',
    html,
    ...extra
  });
}

/** Colour class that renderTickerBar() assigns to each chip, keyed by ticker label. */
function renderedDirections(bar) {
  const out = {};
  const re = /<span class="ticker-label">([^<]*)<\/span>\s*<span class="ticker-val">([^<]*)<\/span>\s*(?:<span class="ticker-chg ([^"]*)">([^<]*)<\/span>)?/g;
  for (const m of bar.innerHTML.matchAll(re)) out[m[1].replace(/&amp;/g, '&')] = { val: m[2], dir: (m[3] || '').trim(), chg: m[4] || '' };
  return out;
}

for (const [name, rows, btcVal, ethVal] of [
  ['"94,200ドル" notation', ROWS_YEN, '94,200ドル', '3,480ドル'],
  ['"USD 94,200" notation', ROWS_USD, 'USD 94,200', 'USD 3,480']
]) {
  test('Issue #18: 4-column table with ' + name + ' -> level, change and colour are extracted', () => {
    const originalDocument = globalThis.document;
    const originalArticles = state.allArticles;
    try {
      const bar = installDocument();
      const art = briefing('art_4col', table(HEADER_4, rows));
      const tickers = extractLatestMarketTickers([art]);

      assert.deepEqual(tickers.map(t => t.label), EXPECTED.map(e => e.label), 'all six targets, in configured order');
      assert.ok(tickers.every(t => t.articleId === 'art_4col'));
      for (const [i, e] of EXPECTED.entries()) {
        assert.equal(tickers[i].chg, e.chg, e.label + ': change comes from column 3, not the 4th commentary column');
      }
      assert.equal(tickers[0].val, rows[0][1]);
      assert.equal(tickers[4].val, btcVal, 'BTC level keeps the dollar-free notation as-is');
      assert.equal(tickers[5].val, ethVal, 'ETH level keeps the dollar-free notation as-is');
      assert.ok(tickers.every(t => !t.val.includes('$') && !t.chg.includes('$')));

      state.allArticles = [art];
      renderTickerBar();
      assert.equal(bar.hidden, false);
      const rendered = renderedDirections(bar);
      for (const e of EXPECTED) {
        assert.ok(rendered[e.label], e.label + ' chip rendered');
        assert.equal(rendered[e.label].dir, e.dir, e.label + ': colour class');
        assert.equal(rendered[e.label].chg, e.chg);
      }
      assert.equal(rendered.BTC.val, btcVal);
    } finally {
      state.allArticles = originalArticles;
      globalThis.document = originalDocument;
    }
  });
}

test('Issue #18: legacy 3-column tables and "$" notation keep working alongside the new format', () => {
  const originalDocument = globalThis.document;
  try {
    installDocument();
    const legacy = table(['アセット', '現在値', '変動'], [
      ['BTC / USD', '$94,200', '+1.8%'],
      ['ETH / USD', '$3,480', '-0.5%'],
      ['日経平均', '52,340.12円', '+1.8%']
    ]);
    const tickers = extractLatestMarketTickers([briefing('art_3col', legacy)]);
    assert.deepEqual(tickers.map(t => [t.label, t.val, t.chg]), [
      ['日経平均', '52,340.12円', '+1.8%'],
      ['BTC', '$94,200', '+1.8%'],
      ['ETH', '$3,480', '-0.5%']
    ]);
  } finally {
    globalThis.document = originalDocument;
  }
});

test('Issue #18: newest briefing wins when a new 4-column table follows older tables', () => {
  const originalDocument = globalThis.document;
  try {
    installDocument();
    const newer = briefing('art_new4', table(HEADER_4, ROWS_USD), { date: '2026-12-20', updated: '2026-12-20 19:00' });
    const older = briefing('art_old4', table(HEADER_4, ROWS_YEN), { date: '2026-12-18', updated: '2026-12-18 19:00' });
    const sorted = [older, newer].sort(compareArticlesDesc);
    const tickers = extractLatestMarketTickers(sorted);
    assert.equal(tickers.find(t => t.label === 'BTC').val, 'USD 94,200');
    assert.ok(tickers.every(t => t.articleId === 'art_new4'));
  } finally {
    globalThis.document = originalDocument;
  }
});

test('Issue #18: digest "YYYY-MM-DD_1230_クリプト見解ダイジェスト" and weekly "YYYY-MM-DD_1900_週次まとめ" display titles', () => {
  assert.equal(formatDisplayTitle('2026-12-17_1230_クリプト見解ダイジェスト'), '12:30 クリプト見解ダイジェスト');
  assert.equal(formatDisplayTitle('2026-12-20_1900_週次まとめ'), '19:00 週次まとめ');

  const digest = normalizeArticle({ id: 'art_d', title: '2026-12-17_1230_クリプト見解ダイジェスト', date: '2026-12-17', updated: '2026-12-17 12:30' });
  assert.equal(digest.section, 'digest');
  assert.equal(digest.category, 'ダイジェスト');

  const weekly = normalizeArticle({ id: 'art_w', title: '2026-12-20_1900_週次まとめ', date: '2026-12-20', updated: '2026-12-20 19:00', section: 'briefing', category: '週次' });
  assert.equal(weekly.section, 'briefing');
  assert.equal(weekly.category, '週次');
});

test('Issue #18: digest (12:30) and weekly (Sun 19:00) sort by date/updated among same-day and adjacent articles', () => {
  const mk = (id, title, date, updated, section, category) =>
    normalizeArticle({ id, title, date, updated, section, category });
  const arts = [
    mk('digest_1230', '2026-12-17_1230_クリプト見解ダイジェスト', '2026-12-17', '2026-12-17 12:30', 'digest', 'ダイジェスト'),
    mk('morning', '2026-12-17_0800_朝ブリーフィング', '2026-12-17', '2026-12-17 08:00', 'briefing', '朝'),
    mk('evening', '2026-12-17_1900_夕ブリーフィング', '2026-12-17', '2026-12-17 19:00', 'briefing', '夕'),
    // Sunday: weekly 19:00, digest 12:30, and an older non-ISO title that must not be pinned first.
    mk('weekly', '2026-12-20_1900_週次まとめ', '2026-12-20', '2026-12-20 19:00', 'briefing', '週次'),
    mk('sun_digest', '2026-12-20_1230_クリプト見解ダイジェスト', '2026-12-20', '2026-12-20 12:30', 'digest', 'ダイジェスト'),
    mk('sun_morning', '2026-12-20_0800_朝ブリーフィング', '2026-12-20', '2026-12-20 08:00', 'briefing', '朝'),
    mk('legacy', '2026年12月10日 朝のマーケットブリーフィング', '2026-12-10', '2026-12-10 08:43', 'briefing', '朝')
  ];
  assert.deepEqual(
    [...arts].sort(compareArticlesDesc).map(a => a.id),
    ['weekly', 'sun_digest', 'sun_morning', 'evening', 'digest_1230', 'morning', 'legacy']
  );
});
