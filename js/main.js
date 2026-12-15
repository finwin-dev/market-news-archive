/**
 * @fileoverview Application entry point, navigation controllers, and event wiring.
 * Loaded via <script type="module" src="js/main.js"></script>.
 */

import { SEARCH_DEBOUNCE_MS, STORAGE_KEYS } from './config.js';
import {
  markAsRead,
  safeGetItem,
  saveSet,
  state,
  toggleBookmark,
  toggleRead,
  toggleSelectedTag
} from './state.js';
import {
  compareArticlesAsc,
  compareArticlesDesc,
  ensureAllMonthChunksLoaded,
  ensureArticleBody,
  ensureMonthChunkLoaded,
  ensureTickerSourcesLoaded,
  fetchArticlesData,
  fetchMarketRegimeDaily,
  getFilteredArticles,
  getUnloadedMonthKeys,
  normalizeArticle
} from './data.js';
import {
  applyFontSize,
  applyTheme,
  renderArticleView,
  renderDailyView,
  renderList,
  renderPager,
  renderRegimeBlock,
  renderSubFilters,
  renderTickerBar,
  renderTrendBar,
  updateCounts,
  updateHeaderHeightVar
} from './render.js';

function scrollReaderToTop() {
  if (window.innerWidth <= 840) {
    document.getElementById('reader').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/**
 * Re-renders every view derived from article metadata after monthly chunks were merged
 * (ticker bar, trend tags, list summaries / read-time, pager).
 */
function refreshAfterChunkLoad() {
  renderTickerBar();
  renderTrendBar();
  renderList();
  renderPager();
}

export async function selectArticle(id, opts = { updateHash: true, scroll: true }) {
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
  renderPager();

  let targetArticle = article;
  if (!targetArticle.bodyLoaded && !targetArticle.html) {
    const bodyEl = document.getElementById('article-body');
    if (bodyEl) bodyEl.innerHTML = '<p class="empty-msg">記事本文を読み込み中...</p>';
    targetArticle = await ensureArticleBody(article, state.allArticles);
    refreshAfterChunkLoad();
    if (state.currentId !== id || state.currentDailyDate) return;
  }

  renderArticleView(targetArticle);
  renderPager();

  if (opts.scroll !== false) scrollReaderToTop();
}

export async function selectDailyView(dateStr, opts = { updateHash: true, scroll: true }) {
  const dayArticles = state.allArticles
    .filter(a => a.date === dateStr)
    .sort(compareArticlesAsc);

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

  if (dayArticles.some(a => !a.bodyLoaded && !a.html)) {
    const bodyEl = document.getElementById('article-body');
    if (bodyEl) bodyEl.innerHTML = '<p class="empty-msg">1日まとめを読み込み中...</p>';
    await ensureMonthChunkLoaded(String(dateStr).slice(0, 7), state.allArticles);
    refreshAfterChunkLoad();
    if (state.currentDailyDate !== dateStr) return;
  }

  const hydratedDayArticles = state.allArticles
    .filter(a => a.date === dateStr)
    .sort(compareArticlesAsc);

  renderDailyView(dateStr, hydratedDayArticles);

  if (opts.scroll !== false) scrollReaderToTop();
}

function bindEvents() {
  let searchTimer = null;
  document.getElementById('search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      const query = document.getElementById('search').value;
      renderList();
      renderPager();
      // Body text (plainText/summary/tags) only exists in monthly chunks; load the missing ones before searching.
      if (query.trim() && getUnloadedMonthKeys(state.allArticles).length) {
        // Newest months load first (2 at a time); refresh results as each chunk arrives, unless the query changed.
        await ensureAllMonthChunksLoaded(state.allArticles, {
          onChunkLoaded: () => {
            if (document.getElementById('search').value === query) refreshAfterChunkLoad();
          }
        });
        if (document.getElementById('search').value !== query) return;
        refreshAfterChunkLoad();
      }
      if (state.currentDailyDate) {
        selectDailyView(state.currentDailyDate, { updateHash: false, scroll: false });
      } else if (state.currentId) {
        selectArticle(state.currentId, { updateHash: false, scroll: false });
      }
    }, SEARCH_DEBOUNCE_MS);
  });

  document.getElementById('ticker-bar').addEventListener('click', e => {
    const chip = e.target.closest('.ticker-chip');
    if (chip && chip.dataset.articleId) selectArticle(chip.dataset.articleId);
  });

  document.getElementById('trend-bar').addEventListener('click', e => {
    const clearBtn = e.target.closest('.trend-clear-btn[data-clear-tag]');
    if (clearBtn) {
      toggleSelectedTag(null);
      renderTrendBar();
      renderList();
      renderPager();
      if (state.currentId && !state.currentDailyDate) {
        const cur = state.allArticles.find(a => a.id === state.currentId);
        if (cur) renderArticleView(cur);
      }
      return;
    }

    const chip = e.target.closest('.trend-chip');
    if (!chip || !chip.dataset.tag) return;
    toggleSelectedTag(chip.dataset.tag);
    renderTrendBar();
    renderList();
    renderPager();
    if (state.currentId && !state.currentDailyDate) {
      const cur = state.allArticles.find(a => a.id === state.currentId);
      if (cur) renderArticleView(cur);
    }
  });

  document.getElementById('article-list').addEventListener('click', e => {
    const dailyBtn = e.target.closest('.daily-view-btn');
    if (dailyBtn && dailyBtn.dataset.daily) {
      selectDailyView(dailyBtn.dataset.daily);
      return;
    }
    const btn = e.target.closest('.article-item');
    if (btn && btn.dataset.id) selectArticle(btn.dataset.id);
  });

  document.getElementById('article-body').addEventListener('click', e => {
    const readBtn = e.target.closest('.read-toggle-btn');
    if (readBtn && readBtn.dataset.readId) {
      const isRead = toggleRead(readBtn.dataset.readId);
      updateCounts();
      renderList();
      readBtn.classList.toggle('is-read', isRead);
      readBtn.setAttribute('aria-pressed', String(isRead));
      readBtn.textContent = isRead ? '✓ 既読（未読に戻す）' : '○ 未読（既読にする）';
      return;
    }

    const bmBtn = e.target.closest('.bookmark-toggle-btn');
    if (bmBtn && bmBtn.dataset.bookmarkId) {
      const saved = toggleBookmark(bmBtn.dataset.bookmarkId);
      updateCounts();
      renderList();
      bmBtn.classList.toggle('saved', saved);
      bmBtn.setAttribute('aria-pressed', String(saved));
      bmBtn.textContent = saved ? '★ 保存済み' : '☆ 保存する';
      return;
    }

    const tagBtn = e.target.closest('.tag-btn');
    if (tagBtn && tagBtn.dataset.tag) {
      const nextTag = toggleSelectedTag(tagBtn.dataset.tag);
      renderTrendBar();
      renderList();
      renderPager();
      document.querySelectorAll('#article-body .tag-btn').forEach(btn => {
        const active = Boolean(nextTag && btn.dataset.tag && btn.dataset.tag.toLowerCase() === nextTag.toLowerCase());
        btn.classList.toggle('active', active);
      });
    }
  });

  document.getElementById('article-pager').addEventListener('click', e => {
    const btn = e.target.closest('.pager-btn');
    if (btn && btn.dataset.id) selectArticle(btn.dataset.id);
  });

  const mobileNav = document.getElementById('mobile-mini-nav');
  if (mobileNav) {
    mobileNav.addEventListener('click', e => {
      const btn = e.target.closest('.mini-nav-btn[data-mobile-action]');
      if (!btn) return;
      const action = btn.dataset.mobileAction;
      if (action === 'list') {
        const sidebar = document.querySelector('.sidebar');
        if (sidebar) sidebar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (action === 'reader') {
        const reader = document.getElementById('reader');
        if (reader) reader.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (action === 'top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }

  document.querySelectorAll('.section-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.section-tab').forEach(t => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      state.currentSection = tab.dataset.section;
      state.currentCategory = 'all';
      renderSubFilters();
      renderList();

      const filtered = getFilteredArticles(state, document.getElementById('search').value);
      if (filtered.length && !filtered.some(a => a.id === state.currentId)) {
        selectArticle(filtered[0].id, { updateHash: true, scroll: false });
      }
    });
  });

  document.getElementById('sub-filters').addEventListener('click', e => {
    const btn = e.target.closest('.filter-btn');
    if (!btn) return;
    document.querySelectorAll('#sub-filters .filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.currentCategory = btn.dataset.cat;
    renderList();
    renderPager();
  });

  document.getElementById('filter-unread').addEventListener('click', e => {
    state.filterUnreadOnly = !state.filterUnreadOnly;
    e.currentTarget.classList.toggle('active', state.filterUnreadOnly);
    e.currentTarget.setAttribute('aria-pressed', String(state.filterUnreadOnly));
    renderList();
    renderPager();
  });

  document.getElementById('filter-bookmark').addEventListener('click', e => {
    state.filterBookmarkedOnly = !state.filterBookmarkedOnly;
    e.currentTarget.classList.toggle('active', state.filterBookmarkedOnly);
    e.currentTarget.setAttribute('aria-pressed', String(state.filterBookmarkedOnly));
    renderList();
    renderPager();
  });

  document.getElementById('mark-all-read').addEventListener('click', () => {
    const filtered = getFilteredArticles(state, document.getElementById('search').value);
    filtered.forEach(a => state.readIds.add(a.id));
    saveSet(STORAGE_KEYS.read, state.readIds);
    updateCounts();
    renderList();
    if (state.currentId && !state.currentDailyDate) {
      const cur = state.allArticles.find(a => a.id === state.currentId);
      if (cur) renderArticleView(cur);
    }
  });

  document.querySelectorAll('.font-btn').forEach(btn => {
    btn.addEventListener('click', () => applyFontSize(btn.dataset.font));
  });

  document.getElementById('theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  window.addEventListener('hashchange', () => {
    const params = new URLSearchParams(location.hash.slice(1));
    const daily = params.get('daily');
    const id = params.get('id');
    if (daily && daily !== state.currentDailyDate) {
      selectDailyView(daily, { updateHash: false, scroll: true });
    } else if (id && id !== state.currentId) {
      selectArticle(id, { updateHash: false, scroll: true });
    }
  });

  window.addEventListener('resize', updateHeaderHeightVar);
}

async function init() {
  // Storage may be blocked (strict privacy settings / sandboxed iframe): never let it abort startup.
  const savedTheme = safeGetItem(STORAGE_KEYS.theme) || safeGetItem('theme') || 'light';
  applyTheme(savedTheme);
  applyFontSize(safeGetItem(STORAGE_KEYS.font) || 'md');
  updateHeaderHeightVar();
  bindEvents();

  fetchMarketRegimeDaily().then(renderRegimeBlock);

  try {
    const raw = await fetchArticlesData();
    state.allArticles = (Array.isArray(raw) ? raw : []).map(normalizeArticle);
    state.allArticles.sort(compareArticlesDesc);

    renderTickerBar();
    updateCounts();
    renderSubFilters();
    renderTrendBar();
    renderList();

    // The light index has no bodies: fetch the chunks behind the newest briefings so the ticker bar can render,
    // then redraw ticker/trend tags/list (independent of which article the URL hash opens).
    ensureTickerSourcesLoaded(state.allArticles).then(refreshAfterChunkLoad).catch(() => {});

    const params = new URLSearchParams(location.hash.slice(1));
    const hashDaily = params.get('daily');
    const hashId = params.get('id');

    if (hashDaily) {
      await selectDailyView(hashDaily, { updateHash: false, scroll: false });
    } else {
      const target = state.allArticles.find(a => a.id === hashId) || state.allArticles[0];
      if (target) await selectArticle(target.id, { updateHash: false, scroll: false });
    }
  } catch (e) {
    document.getElementById('article-list').innerHTML =
      '<p class="empty-msg">記事データの読み込みに失敗しました。</p>';
  }
}

init();
