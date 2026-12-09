/**
 * @fileoverview Application entrypoint: DOM event wiring, IME/debounced search, and initialization.
 * Dependencies: ./config.js, ./state.js, ./articles.js, ./render.js
 */

import { STORAGE_KEYS } from './config.js';
import {
  state,
  saveSet,
  toggleBookmark,
  applyTheme,
  applyFontSize,
  updateHeaderHeightVar
} from './state.js';
import {
  mergeArticles,
  fetchInitialArticlesData,
  loadNextOlderMonth,
  getFiltered
} from './articles.js';
import {
  updateCounts,
  renderTickerBar,
  renderTrendBar,
  renderSubFilters,
  renderList,
  refreshArticleHighlight,
  renderPager,
  selectArticle,
  selectDailyView
} from './render.js';

let isComposingSearch = false;
let searchDebounceTimer = null;

function applySearchFilterNow() {
  renderList();
  renderTrendBar();
  renderPager();
  refreshArticleHighlight();
}

async function handleLoadOlderMonth() {
  if (state.isLoadingMoreMonths) return;
  state.isLoadingMoreMonths = true;
  renderList();
  try {
    const loaded = await loadNextOlderMonth();
    if (loaded) {
      renderTickerBar();
      updateCounts();
      renderTrendBar();
    }
  } catch (_) {
    // Allow retry on network failure
  } finally {
    state.isLoadingMoreMonths = false;
    renderList();
    renderPager();
  }
}

function bindEvents() {
  const searchInput = document.getElementById('search');
  searchInput.addEventListener('compositionstart', () => {
    isComposingSearch = true;
  });
  searchInput.addEventListener('compositionend', () => {
    isComposingSearch = false;
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(applySearchFilterNow, 180);
  });
  searchInput.addEventListener('input', () => {
    if (isComposingSearch) return;
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(applySearchFilterNow, 180);
  });

  document.getElementById('ticker-bar').addEventListener('click', e => {
    const chip = e.target.closest('.ticker-chip');
    if (chip && chip.dataset.articleId) {
      selectArticle(chip.dataset.articleId);
    }
  });

  document.getElementById('trend-bar').addEventListener('click', e => {
    const chip = e.target.closest('.trend-chip');
    if (!chip || !chip.dataset.tag) return;
    const isSame = searchInput.value.trim().toLowerCase() === chip.dataset.tag.toLowerCase();
    searchInput.value = isSame ? '' : chip.dataset.tag;
    clearTimeout(searchDebounceTimer);
    applySearchFilterNow();
  });

  document.getElementById('article-list').addEventListener('click', e => {
    if (e.target.closest('.load-more-months-btn')) {
      handleLoadOlderMonth();
      return;
    }
    const dailyBtn = e.target.closest('.daily-view-btn');
    if (dailyBtn && dailyBtn.dataset.daily) {
      selectDailyView(dailyBtn.dataset.daily);
      return;
    }
    const btn = e.target.closest('.article-item');
    if (btn && btn.dataset.id) {
      selectArticle(btn.dataset.id);
    }
  });

  document.getElementById('article-body').addEventListener('click', e => {
    const bmBtn = e.target.closest('.bookmark-toggle-btn');
    if (bmBtn && bmBtn.dataset.bookmarkId) {
      const saved = toggleBookmark(bmBtn.dataset.bookmarkId);
      updateCounts();
      renderList();
      renderPager();
      bmBtn.classList.toggle('saved', saved);
      bmBtn.textContent = saved ? '★ 保存済み' : '☆ 保存する';
      return;
    }

    const tagBtn = e.target.closest('.tag-btn');
    if (tagBtn && tagBtn.dataset.tag) {
      searchInput.value = tagBtn.dataset.tag;
      clearTimeout(searchDebounceTimer);
      applySearchFilterNow();
    }
  });

  document.getElementById('article-pager').addEventListener('click', e => {
    const btn = e.target.closest('.pager-btn');
    if (btn && btn.dataset.id) {
      selectArticle(btn.dataset.id);
    }
  });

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

      const filtered = getFiltered();
      if (filtered.length && !filtered.some(a => a.id === state.currentId)) {
        selectArticle(filtered[0].id, { updateHash: true, scroll: false });
      } else {
        renderPager();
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
    getFiltered().forEach(a => state.readIds.add(a.id));
    saveSet(STORAGE_KEYS.read, state.readIds);
    updateCounts();
    renderList();
    renderPager();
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

  if (typeof ResizeObserver === 'function') {
    const headerEl = document.getElementById('site-header');
    if (headerEl) {
      new ResizeObserver(updateHeaderHeightVar).observe(headerEl);
    }
  }
  window.addEventListener('resize', updateHeaderHeightVar);
}

async function init() {
  const savedTheme = localStorage.getItem(STORAGE_KEYS.theme) || localStorage.getItem('theme') || 'light';
  applyTheme(savedTheme);
  applyFontSize(localStorage.getItem(STORAGE_KEYS.font) || 'md');
  updateHeaderHeightVar();
  bindEvents();

  try {
    const raw = await fetchInitialArticlesData();
    mergeArticles(raw);

    renderTickerBar();
    updateCounts();
    renderSubFilters();
    renderTrendBar();
    renderList();

    const params = new URLSearchParams(location.hash.slice(1));
    const hashDaily = params.get('daily');
    const hashId = params.get('id');

    if (hashDaily) {
      selectDailyView(hashDaily, { updateHash: false, scroll: false });
    } else {
      const target = state.allArticles.find(a => a.id === hashId) || state.allArticles[0];
      if (target) selectArticle(target.id, { updateHash: false, scroll: false });
    }
  } catch (e) {
    document.getElementById('article-list').innerHTML =
      '<p class="empty-msg">記事データの読み込みに失敗しました。</p>';
  }
}

init();
