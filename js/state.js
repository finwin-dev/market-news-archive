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
 * Safely reads a raw string from localStorage. Returns `fallback` when storage is
 * unavailable (blocked cookies / sandboxed iframe: accessing `localStorage` itself can throw)
 * or when the key is missing.
 * @param {string} key
 * @param {string | null} [fallback]
 * @returns {string | null}
 */
export function safeGetItem(key, fallback = null) {
  try {
    const value = localStorage.getItem(key);
    return value === null || value === undefined ? fallback : value;
  } catch (_) {
    return fallback;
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
  /** @type {string | null} */
  selectedTag: null,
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
 * Toggles the active asset/topic tag filter independently of keyword search.
 * @param {string | null | undefined} tag
 * @returns {string | null}
 */
export function toggleSelectedTag(tag) {
  const normalized = String(tag || '').trim();
  if (!normalized) {
    state.selectedTag = null;
    return null;
  }
  if (state.selectedTag && state.selectedTag.toLowerCase() === normalized.toLowerCase()) {
    state.selectedTag = null;
  } else {
    state.selectedTag = normalized;
  }
  return state.selectedTag;
}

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
 * Toggles read/unread status for an article ID and persists to localStorage.
 * @param {string} id
 * @returns {boolean} New read state (true = read, false = unread)
 */
export function toggleRead(id) {
  if (!id) return false;
  if (state.readIds.has(id)) {
    state.readIds.delete(id);
  } else {
    state.readIds.add(id);
  }
  saveSet(STORAGE_KEYS.read, state.readIds);
  return state.readIds.has(id);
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
