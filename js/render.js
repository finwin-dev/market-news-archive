/**
 * @fileoverview DOM rendering for ticker bar, trend tags, filters, sidebar list, reader, TOC, and pager.
 * Dependencies: ./config.js, ./state.js, ./sanitize.js, ./articles.js
 */

import { SUB_FILTERS } from './config.js';
import { state, markAsRead, updateHeaderHeightVar } from './state.js';
import { escapeHtml, sanitizeHtml } from './sanitize.js';
import {
  formatDisplayTitle,
  extractTimeSortKey,
  getFiltered,
  extractLatestMarketTickers,
  detectTickerDirection
} from './articles.js';

export function getBadgeClass(a) {
  if (a.section === 'digest') return 'cat-badge cat-digest';
  if (a.category === '速報') return 'cat-badge cat-alert';
  return 'cat-badge';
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

export function renderTickerBar() {
  const bar = document.getElementById('ticker-bar');
  const tickers = extractLatestMarketTickers();
  if (!tickers.length) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  bar.innerHTML = tickers
    .map(t => {
      const dirClass = detectTickerDirection(t.chg);
      const chgHtml = t.chg ? `<span class="ticker-chg ${dirClass}">${escapeHtml(t.chg)}</span>` : '';
      return `
        <button type="button" class="ticker-chip" data-article-id="${escapeHtml(t.articleId)}" title="出典ブリーフィングを開く">
          <span class="ticker-label">${escapeHtml(t.label)}</span>
          <span class="ticker-val">${escapeHtml(t.val)}</span>
          ${chgHtml}
        </button>
      `;
    })
    .join('');
  updateHeaderHeightVar();
}

export function renderTrendBar() {
  const bar = document.getElementById('trend-bar');
  const freq = {};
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

  if (!topTags.length) {
    bar.hidden = true;
    return;
  }

  const activeQuery = document.getElementById('search').value.trim().toLowerCase();
  bar.hidden = false;
  bar.innerHTML =
    '<span class="trend-label">注目タグ:</span>' +
    topTags
      .map(tag => {
        const isActive = activeQuery === tag.toLowerCase() ? 'active' : '';
        return `<button type="button" class="trend-chip ${isActive}" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`;
      })
      .join('');
  updateHeaderHeightVar();
}

export function renderSubFilters() {
  const container = document.getElementById('sub-filters');
  const defs = SUB_FILTERS[state.currentSection] || [];
  container.innerHTML = defs
    .map(d => {
      const activeClass = state.currentCategory === d.cat ? 'active' : '';
      const digestClass = d.digest ? 'digest-pill' : '';
      return `<button type="button" class="filter-btn ${digestClass} ${activeClass}" data-cat="${escapeHtml(d.cat)}">${escapeHtml(d.label)}</button>`;
    })
    .join('');
  updateHeaderHeightVar();
}

export function renderList() {
  const items = getFiltered();
  document.getElementById('count').textContent = items.length;
  const container = document.getElementById('article-list');
  const nextMonth = state.availableMonths.find(m => !state.loadedMonths.has(m.month));
  const loadMoreHtml = nextMonth
    ? `<button type="button" class="load-more-months-btn" ${state.isLoadingMoreMonths ? 'disabled' : ''}>${
        state.isLoadingMoreMonths
          ? '読み込み中...'
          : `過去の月を読み込む（${escapeHtml(nextMonth.month)}${nextMonth.count != null ? `・${nextMonth.count}件` : ''}）`
      }</button>`
    : '';

  if (!items.length) {
    container.innerHTML = '<p class="empty-msg">該当する記事がありません。</p>' + loadMoreHtml;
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

    const summaryHtml = a.summary ? `<div class="item-summary">${escapeHtml(a.summary)}</div>` : '';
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
          <span>${escapeHtml(a.updated || '')}</span>
          <span>約${a.readMin}分</span>
        </div>
        ${tagsHtml}
      </button>
    `;
  }
  container.innerHTML = html + loadMoreHtml;
}

export function highlightSearchTerms(rootEl, query) {
  const badge = document.getElementById('search-hit-badge');
  const q = (query || '').trim();
  if (!q) {
    badge.hidden = true;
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
    const text = textNode.nodeValue;
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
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

  if (hitCount > 0) {
    badge.textContent = `本文 ${hitCount}件`;
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

export function refreshArticleHighlight() {
  const bodyEl = document.getElementById('article-body');
  if (!bodyEl) return;
  bodyEl.querySelectorAll('mark.search-hl').forEach(mark => {
    mark.replaceWith(document.createTextNode(mark.textContent || ''));
  });
  bodyEl.normalize();
  highlightSearchTerms(bodyEl, document.getElementById('search').value);
}

export function buildToc(articleEl) {
  const headings = Array.from(articleEl.querySelectorAll('h2'));
  if (headings.length < 3) return;

  const toc = document.createElement('nav');
  toc.className = 'article-toc';
  toc.setAttribute('aria-label', '記事内の目次');

  const title = document.createElement('div');
  title.className = 'article-toc-title';
  title.textContent = 'このページの目次';
  toc.appendChild(title);

  const ul = document.createElement('ul');
  headings.forEach((h, idx) => {
    const id = `sec-${idx + 1}`;
    h.id = id;
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${id}`;
    a.textContent = h.textContent;
    a.addEventListener('click', e => {
      e.preventDefault();
      h.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    li.appendChild(a);
    ul.appendChild(li);
  });
  toc.appendChild(ul);

  const insertAfter = articleEl.querySelector('.article-tags-bar') || articleEl.querySelector('.article-meta-bar');
  if (insertAfter && insertAfter.nextSibling) {
    articleEl.insertBefore(toc, insertAfter.nextSibling);
  }
}

export function renderPager() {
  const pager = document.getElementById('article-pager');
  if (state.currentDailyDate || !state.currentId) {
    pager.hidden = true;
    return;
  }
  const list = getFiltered();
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

export function selectArticle(id, opts = { updateHash: true, scroll: true }) {
  const article = state.allArticles.find(a => a.id === id);
  if (!article) return;

  state.currentDailyDate = null;
  state.currentId = id;
  if (markAsRead(id)) updateCounts();

  if (opts.updateHash !== false) {
    const nextHash = '#id=' + encodeURIComponent(id);
    if (location.hash !== nextHash) location.hash = nextHash;
  }

  renderList();

  const sectionLabel = article.section === 'digest' ? 'クリプト見解ダイジェスト' : 'マーケットブリーフィング';
  const isSaved = state.bookmarkIds.has(article.id);
  const tagsBarHtml = article.tags.length
    ? `<div class="article-tags-bar">${article.tags.map(t => `<button type="button" class="tag-chip tag-btn" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join('')}</div>`
    : '';

  const bodyEl = document.getElementById('article-body');
  bodyEl.innerHTML = `
    <div class="article-meta-bar">
      <div class="meta-left">
        <span class="${getBadgeClass(article)}">${escapeHtml(article.category)}</span>
        <span>${escapeHtml(sectionLabel)}</span>
        <span>更新: ${escapeHtml(article.updated || '')}</span>
        <span>読了目安: 約${article.readMin}分</span>
      </div>
      <button type="button" class="bookmark-toggle-btn ${isSaved ? 'saved' : ''}" data-bookmark-id="${escapeHtml(article.id)}">
        ${isSaved ? '★ 保存済み' : '☆ 保存する'}
      </button>
    </div>
    ${tagsBarHtml}
    ${sanitizeHtml(article.html)}
  `;

  buildToc(bodyEl);
  highlightSearchTerms(bodyEl, document.getElementById('search').value);
  renderPager();

  if (opts.scroll !== false) {
    if (window.innerWidth <= 840) {
      document.getElementById('reader').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
}

export function selectDailyView(dateStr, opts = { updateHash: true, scroll: true }) {
  const filteredDay = getFiltered().filter(a => a.date === dateStr);
  const sourceList = filteredDay.length
    ? filteredDay
    : (opts.updateHash === false ? state.allArticles.filter(a => a.date === dateStr) : []);

  const dayArticles = sourceList.slice().sort((a, b) => {
    const tDiff = extractTimeSortKey(a.title).localeCompare(extractTimeSortKey(b.title));
    return tDiff !== 0 ? tDiff : a.title.localeCompare(b.title);
  });

  if (!dayArticles.length) return;

  state.currentDailyDate = dateStr;
  state.currentId = null;
  let readChanged = false;
  dayArticles.forEach(a => {
    if (markAsRead(a.id)) readChanged = true;
  });
  if (readChanged) updateCounts();

  if (opts.updateHash !== false) {
    const nextHash = '#daily=' + encodeURIComponent(dateStr);
    if (location.hash !== nextHash) location.hash = nextHash;
  }

  renderList();
  renderPager();

  const totalMin = dayArticles.reduce((sum, a) => sum + a.readMin, 0);
  const tocItems = dayArticles
    .map((a, idx) => `<li><a href="#day-item-${idx + 1}">${escapeHtml(formatDisplayTitle(a.title))}（${escapeHtml(a.category)}）</a></li>`)
    .join('');

  const sectionsHtml = dayArticles
    .map((a, idx) => `
      <section class="daily-section-card" id="day-item-${idx + 1}">
        <div class="article-meta-bar">
          <div class="meta-left">
            <span class="${getBadgeClass(a)}">${escapeHtml(a.category)}</span>
            <span>${escapeHtml(formatDisplayTitle(a.title))}</span>
            <span>更新: ${escapeHtml(a.updated || '')}</span>
          </div>
        </div>
        ${sanitizeHtml(a.html)}
      </section>
    `)
    .join('');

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
    ${sectionsHtml}
  `;

  bodyEl.querySelectorAll('.article-toc a').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      const target = document.getElementById(a.getAttribute('href').slice(1));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  highlightSearchTerms(bodyEl, document.getElementById('search').value);

  if (opts.scroll !== false) {
    if (window.innerWidth <= 840) {
      document.getElementById('reader').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
}
