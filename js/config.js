/**
 * @fileoverview Static configuration constants for the Market News Archive frontend.
 * Zero side effects; imported by state.js, data.js, render.js, and main.js.
 */

export const STORAGE_KEYS = Object.freeze({
  theme: 'mna_theme',
  font: 'mna_font',
  read: 'mna_read_ids',
  bookmarks: 'mna_bookmark_ids'
});

export const SUB_FILTERS = Object.freeze({
  all: [
    { cat: 'all', label: 'すべて' },
    { cat: '朝', label: '朝（08:00）' },
    { cat: '昼', label: '昼（12:00）' },
    { cat: '夕', label: '夕（19:00）' },
    { cat: '夜', label: '夜（00:00）' },
    { cat: '速報', label: '速報' },
    { cat: '週次', label: '週次まとめ' },
    { cat: 'ダイジェスト', label: 'クリプト見解ダイジェスト', digest: true },
    { cat: 'プロ考察', label: '暗号資産プロ考察', digest: true }
  ],
  briefing: [
    { cat: 'all', label: 'すべて' },
    { cat: '朝', label: '朝（08:00）' },
    { cat: '昼', label: '昼（12:00）' },
    { cat: '夕', label: '夕（19:00）' },
    { cat: '夜', label: '夜（00:00）' },
    { cat: '速報', label: '速報' },
    { cat: '週次', label: '週次まとめ' }
  ],
  digest: [
    { cat: 'all', label: 'すべて', digest: true },
    { cat: 'ダイジェスト', label: '日次ダイジェスト', digest: true },
    { cat: 'プロ考察', label: '暗号資産プロ考察', digest: true },
    { cat: '過去アーカイブ', label: '過去アーカイブ', digest: true }
  ]
});

export const AUTO_TAG_KEYWORDS = Object.freeze([
  'BTC', 'ETH', '日経平均', 'ドル円', 'FOMC', '耐量子',
  'NVDA', 'ETF', 'DeFi', '原油', '金', 'KOSPI', 'FRB', 'AI'
]);

export const MARKET_TICKER_TARGETS = Object.freeze([
  { key: 'nikkei', label: '日経平均', re: /日経平均/ },
  { key: 'sp500',  label: 'S&P 500',  re: /S&P\s*500/i },
  { key: 'usdjpy', label: 'USD/JPY',  re: /(USD\/JPY|ドル円)/i },
  { key: 'us10y',  label: '米10年債', re: /米10年/ },
  { key: 'btc',    label: 'BTC',      re: /(Bitcoin|ビットコイン|\bBTC\b)/i },
  { key: 'eth',    label: 'ETH',      re: /(Ethereum|イーサリアム|\bETH\b)/i }
]);

export const SEARCH_DEBOUNCE_MS = 180;
export const MAX_HIGHLIGHT_MARKS = 500;
export const MAX_MONTHLY_CHUNKS = 3;
