/**
 * @fileoverview DOM rendering helpers for the Market News Archive UI.
 * All untrusted article HTML is inserted via sanitizeToFragment() (never raw innerHTML).
 * Depends on config.js, state.js, sanitize.js, and data.js.
 */

import { MAX_HIGHLIGHT_MARKS, STORAGE_KEYS, SUB_FILTERS } from './config.js';
import { state } from './state.js';
import { escapeHtml, sanitizeToFragment } from './sanitize.js';
import {
  extractLatestMarketTickers,
  formatDisplayTitle,
  getFilteredArticles,
  validateMarketRegimeDaily
} from './data.js';

function isSelectedTag(tag) {
  return Boolean(state.selectedTag && tag && state.selectedTag.toLowerCase() === String(tag).toLowerCase());
}

function formatRegimeMetricValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number') return String(val).trim();
  if (Array.isArray(val)) {
    return val
      .map(item => {
        if (typeof item === 'string' || typeof item === 'number') return String(item).trim();
        if (item && typeof item === 'object') {
          const sym = item.symbol || item.asset || item.label || item.name || '';
          const v = item.rate ?? item.value ?? item.text ?? '';
          return sym && v !== '' ? `${sym}: ${v}` : String(v || sym).trim();
        }
        return '';
      })
      .filter(Boolean)
      .join(' / ');
  }
  if (typeof val === 'object') {
    if (val.value !== undefined || val.text !== undefined) {
      const main = val.value ?? val.text;
      const status = val.status || val.signal || '';
      return status ? `${main} (${status})` : String(main);
    }
    return Object.entries(val)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' / ');
  }
  return '';
}

export function updateHeaderHeightVar() {
  const header = document.getElementById('site-header');
  if (header) {
    document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
  }
}

export function applyTheme(theme) {
  const valid = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', valid);
  try {
    localStorage.setItem(STORAGE_KEYS.theme, valid);
    localStorage.setItem('theme', valid);
  } catch (_) {}
  const toggleBtn = document.getElementById('theme-toggle');
  if (toggleBtn) toggleBtn.textContent = valid === 'dark' ? '☀️' : '🌙';
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', valid === 'dark' ? '#0b1120' : '#ffffff');
}

export function applyFontSize(size) {
  const valid = ['sm', 'md', 'lg'].includes(size) ? size : 'md';
  document.documentElement.setAttribute('data-font', valid);
  try {
    localStorage.setItem(STORAGE_KEYS.font, valid);
  } catch (_) {}
  document.querySelectorAll('.font-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.font === valid);
  });
}

export function getBadgeClass(article) {
  if (article.section === 'digest') return 'cat-badge cat-digest';
  if (article.category === '速報') return 'cat-badge cat-alert';
  return 'cat-badge';
}

export function renderTickerBar() {
  const bar = document.getElementById('ticker-bar');
  if (!bar) return;
  const tickers = extractLatestMarketTickers(state.allArticles);
  if (!tickers.length) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  bar.innerHTML = tickers.map(t => {
    let dirClass = '';
    if (/[+＋]/.test(t.chg)) dirClass = 'up';
    else if (/[-−▲▼]/.test(t.chg)) dirClass = 'down';
    const chgHtml = t.chg ? `<span class="ticker-chg ${dirClass}">${escapeHtml(t.chg)}</span>` : '';
    return `
      <button type="button" class="ticker-chip" data-article-id="${escapeHtml(t.articleId)}" title="出典ブリーフィングを開く">
        <span class="ticker-label">${escapeHtml(t.label)}</span>
        <span class="ticker-val">${escapeHtml(t.val)}</span>
        ${chgHtml}
      </button>
    `;
  }).join('');
  updateHeaderHeightVar();
}

/**
 * Renders the optional daily market regime banner (#regime-banner).
 * Remains hidden when data is null or invalid (Fail-Soft).
 * @param {Record<string, any> | null} data
 */
export function renderRegimeBlock(data) {
  const banner = document.getElementById('regime-banner');
  if (!banner) return;

  const valid = validateMarketRegimeDaily(data);
  if (!valid) {
    banner.hidden = true;
    banner.textContent = '';
    updateHeaderHeightVar();
    return;
  }

  const regimeText = String(valid.regime ?? valid.regimeTag ?? '').trim();
  const dateText = String(valid.date ?? valid.updatedAt ?? '').trim();
  const summaryText = String(valid.summary ?? valid.note ?? '').trim();

  const items = [];
  const cbText = formatRegimeMetricValue(valid.coinbasePremium);
  if (cbText) items.push({ label: 'Coinbase Premium', value: cbText });

  const skewText = formatRegimeMetricValue(valid.deribit25dSkew ?? valid.skew25d);
  if (skewText) items.push({ label: 'Deribit 25d Skew', value: skewText });

  const frText = formatRegimeMetricValue(valid.fundingRates ?? valid.majorFr ?? valid.fr);
  if (frText) items.push({ label: '主要FR', value: frText });

  if (Array.isArray(valid.metrics)) {
    for (const m of valid.metrics.slice(0, 6)) {
      if (!m || typeof m !== 'object') continue;
      const lbl = String(m.label || m.name || '').trim();
      const val = formatRegimeMetricValue(m.value ?? m.text ?? '');
      if (lbl && val) items.push({ label: lbl, value: val });
    }
  }

  if (!regimeText && !items.length) {
    banner.hidden = true;
    banner.textContent = '';
    updateHeaderHeightVar();
    return;
  }

  const regimeKey = regimeText.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const regimeBadgeHtml = regimeText
    ? `<span class="regime-pill" data-regime="${escapeHtml(regimeKey)}">${escapeHtml(regimeText)}</span>`
    : '';
  const dateHtml = dateText
    ? `<span class="regime-date">${escapeHtml(dateText)}</span>`
    : '';
  const itemsHtml = items
    .map(
      item =>
        `<span class="regime-metric"><span class="regime-metric-label">${escapeHtml(item.label)}</span><strong class="regime-metric-val">${escapeHtml(item.value)}</strong></span>`
    )
    .join('');
  const summaryHtml = summaryText
    ? `<span class="regime-summary">${escapeHtml(summaryText)}</span>`
    : '';

  banner.innerHTML = `
    <div class="regime-banner-inner">
      <span class="regime-title">日次相場レジーム</span>
      ${regimeBadgeHtml}
      ${dateHtml}
      ${itemsHtml}
      ${summaryHtml}
    </div>
  `;
  banner.hidden = false;
  updateHeaderHeightVar();
}

export function renderTrendBar() {
  const bar = document.getElementById('trend-bar');
  if (!bar) return;
  const freq = Object.create(null);
  state.allArticles.slice(0, 30).forEach(a => {
    a.tags.forEach(t => {
      if (t === '速報') return;
      freq[t] = (freq[t] || 0) + 1;
    });
  });
  const topTags = Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag]) => tag);

  if (!topTags.length && !state.selectedTag) {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  const chipsHtml = topTags.map(tag => {
    const activeClass = isSelectedTag(tag) ? 'active' : '';
    return `<button type="button" class="trend-chip ${activeClass}" data-tag="${escapeHtml(tag)}" aria-pressed="${activeClass ? 'true' : 'false'}">#${escapeHtml(tag)}</button>`;
  }).join('');
  const clearHtml = state.selectedTag
    ? `<button type="button" class="trend-clear-btn" data-clear-tag="1" title="タグ絞り込みを解除">✕ #${escapeHtml(state.selectedTag)} 解除</button>`
    : '';

  bar.innerHTML = `<span class="trend-label">注目タグ:</span>${chipsHtml}${clearHtml}`;
  updateHeaderHeightVar();
}

export function updateCounts() {
  const briefingCount = state.allArticles.filter(a => a.section === 'briefing').length;
  const digestCount = state.allArticles.filter(a => a.section === 'digest').length;
  const unreadCount = state.allArticles.filter(a => !state.readIds.has(a.id)).length;
  const bmCount = state.allArticles.filter(a => state.bookmarkIds.has(a.id)).length;

  document.getElementById('count-all').textContent = state.allArticles.length;
  document.getElementById('count-briefing').textContent = briefingCount;
  document.getElementById('count-digest').textContent = digestCount;
  document.getElementById('unread-count').textContent = unreadCount;
  document.getElementById('bookmark-count').textContent = bmCount;
}

export function renderSubFilters() {
  const container = document.getElementById('sub-filters');
  const defs = SUB_FILTERS[state.currentSection] || [];
  container.innerHTML = defs.map(d => {
    const activeClass = state.currentCategory === d.cat ? 'active' : '';
    const digestClass = d.digest ? 'digest-pill' : '';
    return `<button type="button" class="filter-btn ${digestClass} ${activeClass}" data-cat="${escapeHtml(d.cat)}">${escapeHtml(d.label)}</button>`;
  }).join('');
  updateHeaderHeightVar();
}

export function renderList() {
  const query = document.getElementById('search').value;
  const items = getFilteredArticles(state, query);
  document.getElementById('count').textContent = items.length;
  const container = document.getElementById('article-list');

  if (!items.length) {
    container.innerHTML = '<p class="empty-msg">該当する記事がありません。</p>';
    return;
  }

  let html = '';
  let lastDate = null;
  for (const a of items) {
    if (a.date !== lastDate) {
      const isDailyActive = state.currentDailyDate === a.date ? 'active' : '';
      html += `
        <div class="date-group-row">
          <span class="date-group-label">${escapeHtml(a.date)}</span>
          <button type="button" class="daily-view-btn ${isDailyActive}" data-daily="${escapeHtml(a.date)}">1日まとめ</button>
        </div>
      `;
      lastDate = a.date;
    }

    const isRead = state.readIds.has(a.id);
    const isBookmarked = state.bookmarkIds.has(a.id);
    const classes = ['article-item'];
    if (!state.currentDailyDate && a.id === state.currentId) classes.push('active');
    if (isRead) classes.push('is-read');
    if (a.section === 'digest') classes.push('is-digest');
    if (a.category === '速報') classes.push('is-alert');

    const previewText = a.summary || (Array.isArray(a.headlines) && a.headlines[0]) || '';
    const summaryHtml = previewText ? `<div class="item-summary">${escapeHtml(previewText)}</div>` : '';
    const regimeHtml = a.regimeTag
      ? `<span class="regime-mini-badge">${escapeHtml(a.regimeTag)}</span>`
      : '';
    const tagsHtml = a.tags.length
      ? `<div class="item-tags">${a.tags.slice(0, 4).map(t => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}</div>`
      : '';

    html += `
      <button type="button" class="${classes.join(' ')}" data-id="${escapeHtml(a.id)}">
        <div class="item-title-row">
          ${isRead ? '' : '<span class="unread-dot" aria-label="未読"></span>'}
          <span class="item-title">${escapeHtml(formatDisplayTitle(a.title))}</span>
          ${isBookmarked ? '<span class="item-star" aria-label="保存済み">★</span>' : ''}
        </div>
        ${summaryHtml}
        <div class="item-meta">
          <span class="${getBadgeClass(a)}">${escapeHtml(a.category)}</span>
          ${regimeHtml}
          <span>${escapeHtml(a.updated || '')}</span>
          <span>約${Number(a.readMin) || 1}分</span>
        </div>
        ${tagsHtml}
      </button>
    `;
  }
  container.innerHTML = html;
}

export function renderPager() {
  const pager = document.getElementById('article-pager');
  if (state.currentDailyDate || !state.currentId) {
    pager.hidden = true;
    return;
  }
  const list = getFilteredArticles(state, document.getElementById('search').value);
  const idx = list.findIndex(a => a.id === state.currentId);
  if (idx === -1 || list.length <= 1) {
    pager.hidden = true;
    return;
  }

  const newer = idx > 0 ? list[idx - 1] : null;
  const older = idx < list.length - 1 ? list[idx + 1] : null;

  pager.hidden = false;
  pager.innerHTML = `
    ${newer ? `
      <button type="button" class="pager-btn prev" data-id="${escapeHtml(newer.id)}">
        <span class="pager-dir">← 新しい記事</span>
        <span class="pager-title">${escapeHtml(formatDisplayTitle(newer.title))}</span>
      </button>
    ` : '<div></div>'}
    ${older ? `
      <button type="button" class="pager-btn next" data-id="${escapeHtml(older.id)}">
        <span class="pager-dir">前の記事 →</span>
        <span class="pager-title">${escapeHtml(formatDisplayTitle(older.title))}</span>
      </button>
    ` : '<div></div>'}
  `;
}

/**
 * Safely highlights search matches in text nodes with an upper bound to prevent UI freeze.
 * @param {HTMLElement} rootEl
 * @param {string} query
 */
export function highlightSearchTerms(rootEl, query) {
  const badge = document.getElementById('search-hit-badge');
  const q = (query || '').trim();
  if (!q) {
    if (badge) badge.hidden = true;
    return;
  }

  const escapedRe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escapedRe, 'gi');
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) {
    if (!n.parentElement || n.parentElement.closest('script, style, .article-meta-bar, .article-tags-bar')) continue;
    if (re.test(n.nodeValue)) {
      textNodes.push(n);
    }
    re.lastIndex = 0;
  }

  let hitCount = 0;
  for (const textNode of textNodes) {
    if (hitCount >= MAX_HIGHLIGHT_MARKS) break;
    const text = textNode.nodeValue;
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null && hitCount < MAX_HIGHLIGHT_MARKS) {
      if (m.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
      }
      const mark = document.createElement('mark');
      mark.className = 'search-hl';
      mark.textContent = m[0];
      frag.appendChild(mark);
      hitCount++;
      lastIdx = m.index + m[0].length;
    }
    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
  }

  if (badge) {
    if (hitCount > 0) {
      badge.textContent = hitCount >= MAX_HIGHLIGHT_MARKS ? `本文 ${hitCount}件+` : `本文 ${hitCount}件`;
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }
}

/**
 * Builds a native <details class="article-toc"><summary> collapsible table of contents
 * when the article contains 2 or more h2 headings (collapsed by default on <= 840px viewports).
 * @param {HTMLElement} articleEl
 * @param {Document} [doc=document]
 */
export function buildToc(articleEl, doc = document) {
  const headings = Array.from(articleEl.querySelectorAll('h2'));
  if (headings.length < 2) return null;

  const toc = doc.createElement('details');
  toc.className = 'article-toc';
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 840;
  if (!isMobile) {
    toc.open = true;
  }

  const summary = doc.createElement('summary');
  summary.className = 'article-toc-title';
  summary.textContent = `このページの目次（${headings.length}）`;
  toc.appendChild(summary);

  const nav = doc.createElement('nav');
  nav.setAttribute('aria-label', '記事内の目次');

  const ul = doc.createElement('ul');
  headings.forEach((h, idx) => {
    const id = `sec-${idx + 1}`;
    h.id = id;
    const li = doc.createElement('li');
    const a = doc.createElement('a');
    a.href = `#${id}`;
    a.textContent = h.textContent;
    a.addEventListener('click', e => {
      e.preventDefault();
      if (typeof h.scrollIntoView === 'function') {
        h.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    li.appendChild(a);
    ul.appendChild(li);
  });
  nav.appendChild(ul);
  toc.appendChild(nav);

  const insertAfter =
    articleEl.querySelector('.article-brief-card') ||
    articleEl.querySelector('.article-tags-bar') ||
    articleEl.querySelector('.article-meta-bar');
  if (insertAfter && insertAfter.nextSibling) {
    articleEl.insertBefore(toc, insertAfter.nextSibling);
  } else {
    articleEl.appendChild(toc);
  }
  return toc;
}

/**
 * Builds escapeHtml-escaped opening template card HTML for structured article metadata.
 * Returns empty string when all metadata fields are empty (backward compatibility).
 * @param {Record<string, any>} article
 * @returns {string}
 */
export function buildArticleBriefCardHtml(article) {
  const regimeTag = String(article?.regimeTag || '').trim();
  const headlines = Array.isArray(article?.headlines) ? article.headlines.filter(Boolean).slice(0, 3) : [];
  const watchAssets = Array.isArray(article?.watchAssets) ? article.watchAssets.filter(Boolean) : [];
  const upcomingEvents = Array.isArray(article?.upcomingEvents) ? article.upcomingEvents.filter(Boolean) : [];

  if (!regimeTag && !headlines.length && !watchAssets.length && !upcomingEvents.length) {
    return '';
  }

  const regimeKey = regimeTag.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const headerHtml = regimeTag
    ? `<div class="brief-card-header"><span class="regime-pill" data-regime="${escapeHtml(regimeKey)}">${escapeHtml(regimeTag)}</span><span class="brief-card-label">要点・注目ポイント</span></div>`
    : '<div class="brief-card-header"><span class="brief-card-label">要点・注目ポイント</span></div>';

  const headlinesHtml = headlines.length
    ? `<ul class="brief-headlines">${headlines.map(h => `<li>${escapeHtml(h)}</li>`).join('')}</ul>`
    : '';

  const assetsHtml = watchAssets.length
    ? `
      <div class="brief-meta-group">
        <span class="brief-meta-label">注目アセット</span>
        <div class="brief-asset-chips">
          ${watchAssets.map(w => `<button type="button" class="tag-chip tag-btn ${isSelectedTag(w) ? 'active' : ''}" data-tag="${escapeHtml(w)}">${escapeHtml(w)}</button>`).join('')}
        </div>
      </div>
    `
    : '';

  const eventsHtml = upcomingEvents.length
    ? `
      <div class="brief-meta-group">
        <span class="brief-meta-label">直近イベント予定 (JST)</span>
        <ul class="brief-events">${upcomingEvents.map(ev => `<li>${escapeHtml(ev)}</li>`).join('')}</ul>
      </div>
    `
    : '';

  const metaGridHtml = assetsHtml || eventsHtml
    ? `<div class="brief-meta-grid">${assetsHtml}${eventsHtml}</div>`
    : '';

  return `<section class="article-brief-card" aria-label="記事要点">${headerHtml}${headlinesHtml}${metaGridHtml}</section>`;
}

/**
 * Renders a single article view, appending sanitized DOM nodes directly (no double-parse).
 * @param {Record<string, any>} article
 */
export function renderArticleView(article) {
  const sectionLabel = article.section === 'digest' ? 'クリプト見解ダイジェスト' : 'マーケットブリーフィング';
  const isSaved = state.bookmarkIds.has(article.id);
  const isRead = state.readIds.has(article.id);
  const tagsBarHtml = article.tags.length
    ? `<div class="article-tags-bar">${article.tags.map(t => `<button type="button" class="tag-chip tag-btn ${isSelectedTag(t) ? 'active' : ''}" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join('')}</div>`
    : '';
  const briefCardHtml = buildArticleBriefCardHtml(article);

  const bodyEl = document.getElementById('article-body');
  bodyEl.innerHTML = `
    <div class="article-meta-bar">
      <div class="meta-left">
        <span class="${getBadgeClass(article)}">${escapeHtml(article.category)}</span>
        <span>${escapeHtml(sectionLabel)}</span>
        <span>更新: ${escapeHtml(article.updated || '')}</span>
        <span>読了目安: 約${Number(article.readMin) || 1}分</span>
      </div>
      <div class="meta-actions">
        <button type="button" class="read-toggle-btn ${isRead ? 'is-read' : ''}" data-read-id="${escapeHtml(article.id)}" aria-pressed="${isRead ? 'true' : 'false'}">
          ${isRead ? '✓ 既読（未読に戻す）' : '○ 未読（既読にする）'}
        </button>
        <button type="button" class="bookmark-toggle-btn ${isSaved ? 'saved' : ''}" data-bookmark-id="${escapeHtml(article.id)}" aria-pressed="${isSaved ? 'true' : 'false'}">
          ${isSaved ? '★ 保存済み' : '☆ 保存する'}
        </button>
      </div>
    </div>
    ${tagsBarHtml}
    ${briefCardHtml}
  `;

  if (article.html) {
    bodyEl.appendChild(sanitizeToFragment(article.html));
  } else {
    const emptyP = document.createElement('p');
    emptyP.className = 'empty-msg';
    emptyP.textContent = '本文データを読み込めませんでした。';
    bodyEl.appendChild(emptyP);
  }
  buildToc(bodyEl);
  highlightSearchTerms(bodyEl, document.getElementById('search').value);
}

/**
 * Renders the daily timeline view for a given YYYY-MM-DD date.
 * @param {string} dateStr
 * @param {Array<Record<string, any>>} dayArticles
 */
export function renderDailyView(dateStr, dayArticles) {
  const totalMin = dayArticles.reduce((sum, a) => sum + (Number(a.readMin) || 1), 0);
  const tocItems = dayArticles.map((a, idx) =>
    `<li><a href="#day-item-${idx + 1}">${escapeHtml(formatDisplayTitle(a.title))}（${escapeHtml(a.category)}）</a></li>`
  ).join('');

  const bodyEl = document.getElementById('article-body');
  bodyEl.innerHTML = `
    <div class="article-meta-bar">
      <div class="meta-left">
        <span class="cat-badge">1日まとめ</span>
        <span>${escapeHtml(dateStr)}（全${dayArticles.length}件・読了目安 約${totalMin}分）</span>
      </div>
    </div>
    <nav class="article-toc" aria-label="この日の記事一覧">
      <div class="article-toc-title">${escapeHtml(dateStr)} のタイムライン</div>
      <ul>${tocItems}</ul>
    </nav>
  `;

  dayArticles.forEach((a, idx) => {
    const sectionEl = document.createElement('section');
    sectionEl.className = 'daily-section-card';
    sectionEl.id = `day-item-${idx + 1}`;
    sectionEl.innerHTML = `
      <div class="article-meta-bar">
        <div class="meta-left">
          <span class="${getBadgeClass(a)}">${escapeHtml(a.category)}</span>
          <span>${escapeHtml(formatDisplayTitle(a.title))}</span>
          <span>更新: ${escapeHtml(a.updated || '')}</span>
        </div>
      </div>
    `;
    sectionEl.appendChild(sanitizeToFragment(a.html));
    bodyEl.appendChild(sectionEl);
  });

  bodyEl.querySelectorAll('.article-toc a').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      const target = document.getElementById(a.getAttribute('href').slice(1));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  highlightSearchTerms(bodyEl, document.getElementById('search').value);
}
