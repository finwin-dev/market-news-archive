/**
 * @fileoverview Regression tests for Issue #4: localStorage access must never abort startup
 * when storage is blocked (strict privacy settings, sandboxed iframes).
 * Run with: node --test tests/storage.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadJsonSet, safeGetItem, saveSet } from '../js/state.js';
import { applyFontSize, applyTheme } from '../js/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

/** Runs fn while globalThis.localStorage is replaced; always restores the original descriptor. */
function withLocalStorage(descriptor, fn) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
  try {
    return fn();
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
}

/** Accessing the property itself throws, like Safari/Firefox with site data blocked. */
const BLOCKED = {
  get() {
    throw new DOMException('Blocked', 'SecurityError');
  }
};

/** localStorage exists but every method throws (quota / disabled storage). */
const THROWING_METHODS = {
  value: {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); }
  }
};

function withStubDocument(fn) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      documentElement: { setAttribute() {} },
      getElementById: () => null,
      querySelectorAll: () => []
    }
  });
  try {
    return fn();
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  }
}

test('safeGetItem returns fallback when accessing localStorage throws', () => {
  withLocalStorage(BLOCKED, () => {
    assert.equal(safeGetItem('mna_theme'), null);
    assert.equal(safeGetItem('mna_theme', 'light'), 'light');
  });
});

test('safeGetItem returns fallback when getItem throws or localStorage is undefined', () => {
  withLocalStorage(THROWING_METHODS, () => {
    assert.equal(safeGetItem('mna_font', 'md'), 'md');
  });
  withLocalStorage({ value: undefined }, () => {
    assert.equal(safeGetItem('mna_font', 'md'), 'md');
  });
});

test('safeGetItem returns stored value, and fallback for missing keys', () => {
  const store = new Map([['mna_theme', 'dark']]);
  withLocalStorage({ value: { getItem: k => (store.has(k) ? store.get(k) : null) } }, () => {
    assert.equal(safeGetItem('mna_theme', 'light'), 'dark');
    assert.equal(safeGetItem('missing', 'x'), 'x');
    assert.equal(safeGetItem('missing'), null);
  });
});

test('existing persistence helpers stay safe when storage is blocked', () => {
  withLocalStorage(BLOCKED, () => {
    assert.deepEqual(loadJsonSet('mna_read_ids'), []);
    assert.doesNotThrow(() => saveSet('mna_read_ids', new Set(['a'])));
    withStubDocument(() => {
      assert.doesNotThrow(() => applyTheme('dark'));
      assert.doesNotThrow(() => applyFontSize('lg'));
    });
  });
});

test('js/main.js init() path never touches localStorage directly', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  assert.ok(!/\blocalStorage\b/.test(src), 'main.js must use safeGetItem()/saveSet(), not raw localStorage');
  assert.match(src, /safeGetItem\(STORAGE_KEYS\.theme\)/);
  assert.match(src, /safeGetItem\(STORAGE_KEYS\.font\)/);
});
