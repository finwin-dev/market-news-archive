/**
 * @fileoverview Centralized client-side state and safe localStorage persistence.
 * Depends only on config.js.
 */

import { STORAGE_KEYS } from './config.js';

/**
 * Safely reads a string array from localStorage.
 * @param {string} key
 * @returns {string[]}
 */
export function loadJsonSet(key) {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(v => typeof v === 'string') : [];
  } catch (_) {
    return [];
  }
}

/**
 * Safely persists a Set<string> to localStorage.
 * @param {string} key
 * @param {Set<string>} set
 */
export function saveSet(key, set) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch (_) {}
}

/**
 * Shared mutable application state.
 */
export const state = {
  /** @type {Array<Record<string, any>>} */
  allArticles: [],
  /** @type {'all' | 'briefing' | 'digest'} */
  currentSection: 'all',
  currentCategory: 'all',
  filterUnreadOnly: false,
  filterBookmarkedOnly: false,
  /** @type {string | null} */
  currentId: null,
  /** @type {string | null} */
  currentDailyDate: null,
  readIds: new Set(loadJsonSet(STORAGE_KEYS.read)),
  bookmarkIds: new Set(loadJsonSet(STORAGE_KEYS.bookmarks))
};

/**
 * Marks an article ID as read and persists if newly added.
 * @param {string} id
 * @returns {boolean} true if state changed
 */
export function markAsRead(id) {
  if (!id || state.readIds.has(id)) return false;
  state.readIds.add(id);
  saveSet(STORAGE_KEYS.read, state.readIds);
  return true;
}

/**
 * Toggles bookmark status for an article ID.
 * @param {string} id
 * @returns {boolean} New bookmarked state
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
