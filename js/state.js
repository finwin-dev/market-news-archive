/**
 * @fileoverview Centralized UI/application state, localStorage persistence, and theme/font controls.
 * Dependencies: ./config.js
 */

import { STORAGE_KEYS } from './config.js';

/**
 * Loads a string array from localStorage safely.
 * @param {string} key
 * @return {string[]}
 */
export function loadJsonSet(key) {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

/**
 * Persists a Set as a JSON array in localStorage.
 * @param {string} key
 * @param {Set<string>} set
 */
export function saveSet(key, set) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch (_) {}
}

export const state = {
  allArticles: [],
  availableMonths: [],
  loadedMonths: new Set(),
  isLoadingMoreMonths: false,
  currentSection: 'all',
  currentCategory: 'all',
  filterUnreadOnly: false,
  filterBookmarkedOnly: false,
  currentId: null,
  currentDailyDate: null,
  readIds: new Set(loadJsonSet(STORAGE_KEYS.read)),
  bookmarkIds: new Set(loadJsonSet(STORAGE_KEYS.bookmarks))
};

/**
 * Marks an article ID as read. Returns true if state changed.
 * @param {string} id
 * @return {boolean}
 */
export function markAsRead(id) {
  if (state.readIds.has(id)) return false;
  state.readIds.add(id);
  saveSet(STORAGE_KEYS.read, state.readIds);
  return true;
}

/**
 * Toggles bookmark state for an article ID and returns the new saved state.
 * @param {string} id
 * @return {boolean}
 */
export function toggleBookmark(id) {
  if (state.bookmarkIds.has(id)) {
    state.bookmarkIds.delete(id);
  } else {
    state.bookmarkIds.add(id);
  }
  saveSet(STORAGE_KEYS.bookmarks, state.bookmarkIds);
  return state.bookmarkIds.has(id);
}

/**
 * Applies light or dark theme and updates meta theme-color.
 * @param {'light'|'dark'} theme
 */
export function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEYS.theme, theme);
  localStorage.setItem('theme', theme);
  document.getElementById('theme-toggle').textContent = theme === 'dark' ? '☀️' : '🌙';
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0b1120' : '#ffffff');
}

/**
 * Applies reader font size ('sm' | 'md' | 'lg') and updates aria-pressed buttons.
 * @param {string} size
 */
export function applyFontSize(size) {
  const valid = ['sm', 'md', 'lg'].includes(size) ? size : 'md';
  document.documentElement.setAttribute('data-font', valid);
  localStorage.setItem(STORAGE_KEYS.font, valid);
  document.querySelectorAll('.font-btn').forEach(btn => {
    const isActive = btn.dataset.font === valid;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
}

/**
 * Updates --header-h CSS variable from the current header height.
 */
export function updateHeaderHeightVar() {
  const header = document.getElementById('site-header');
  if (header) {
    document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
  }
}
