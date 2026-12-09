/**
 * @fileoverview Zero-dependency security & regression test suite (Node.js 18+).
 * Run with: node --test tests/security.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  ALLOWED_TAGS,
  DROP_SUBTREE_TAGS,
  escapeHtml,
  isValidMonthKey,
  sanitizeHref
} from '../js/sanitize.js';
import {
  extractValidMonthKeys,
  formatDisplayTitle,
  normalizeArticle
} from '../js/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('escapeHtml escapes all 5 critical HTML characters', () => {
  assert.equal(
    escapeHtml(`<a href="x" title='y'>&`),
    '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;'
  );
});

test('sanitizeHref allows only http, https, and safe #fragments', () => {
  assert.equal(sanitizeHref('https://example.com/news?a=1'), 'https://example.com/news?a=1');
  assert.equal(sanitizeHref('http://example.com/path'), 'http://example.com/path');
  assert.equal(sanitizeHref('#sec-1'), '#sec-1');

  assert.equal(sanitizeHref('javascript:alert(1)'), null);
  assert.equal(sanitizeHref('  JaVaScRiPt:alert(1)'), null);
  assert.equal(sanitizeHref('java\x00script:alert(1)'), null);
  assert.equal(sanitizeHref('data:text/html,test'), null);
  assert.equal(sanitizeHref('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeHref('//evil.example/x'), null);
  assert.equal(sanitizeHref('#bad"attr'), null);
});

test('isValidMonthKey & extractValidMonthKeys support GAS v2 objects and block traversal', () => {
  assert.equal(isValidMonthKey('2026-12'), true);
  assert.equal(isValidMonthKey('2026-01'), true);
  assert.equal(isValidMonthKey('2026-00'), false);
  assert.equal(isValidMonthKey('../secret'), false);

  const v2Months = [
    { month: '2026-12', count: 10, file: 'posts/2026-12.json' },
    { month: '../evil', count: 1, file: 'posts/../evil.json' },
    { month: '2026-11', count: 8, file: 'posts/2026-11.json' }
  ];
  assert.deepEqual(extractValidMonthKeys(v2Months), ['2026-12', '2026-11']);
  assert.deepEqual(extractValidMonthKeys(['2026-12', 'unknown', '2026-10']), ['2026-12', '2026-10']);
});

test('sanitizer allowlist & drop-subtree sets enforce strict separation', () => {
  for (const dangerous of ['SCRIPT', 'STYLE', 'IFRAME', 'SVG', 'MATH', 'BASE', 'FORM', 'TEMPLATE']) {
    assert.equal(ALLOWED_TAGS.has(dangerous), false, `${dangerous} must not be allowed`);
    assert.equal(DROP_SUBTREE_TAGS.has(dangerous), true, `${dangerous} must drop entire subtree`);
  }
  for (const safe of ['H1', 'H2', 'H5', 'H6', 'P', 'UL', 'LI', 'TABLE', 'TR', 'TD', 'A', 'STRONG', 'CODE']) {
    assert.equal(ALLOWED_TAGS.has(safe), true, `${safe} should be allowed`);
  }
});

test('normalizeArticle & formatDisplayTitle handle normal and edge inputs', () => {
  const art = normalizeArticle({
    id: 'art_0123456789abcdef',
    title: '2026-12-08_2100_クリプト見解ダイジェスト',
    plainText: 'BTC と ETH の動向'
  });
  assert.equal(art.section, 'digest');
  assert.equal(art.category, 'ダイジェスト');
  assert.equal(art.date, '2026-12-08');
  assert.deepEqual(art.tags, ['BTC', 'ETH']);
  assert.equal(formatDisplayTitle(art.title), '21:00 クリプト見解ダイジェスト');
});

test('index.html enforces strict CSP, Referrer Policy, and ES module entry', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /base-uri 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
  assert.match(html, /<meta name="referrer" content="strict-origin-when-cross-origin" \/>/);
  assert.match(html, /<script type="module" src="js\/main\.js"><\/script>/);
});

test('.gitignore excludes backups, GAS scripts, and zip archives', () => {
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  for (const pattern of ['gas-sync/', '_backup_*/', '*.gs', '*.zip']) {
    assert.ok(gi.includes(pattern), `.gitignore must include ${pattern}`);
  }
});

test('GAS DriveCollector.gs & MarkdownConverter.gs enforce security invariants', () => {
  const dcPath = path.join(ROOT, 'gas-sync/DriveCollector.gs');
  const mcPath = path.join(ROOT, 'gas-sync/MarkdownConverter.gs');
  if (!fs.existsSync(dcPath) || !fs.existsSync(mcPath)) return;

  const dcCode = fs.readFileSync(dcPath, 'utf8');
  const dcNoComments = dcCode.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(dcNoComments, /\bdata\.html\b/, 'Raw data.html passthrough must not be used');
  assert.match(dcNoComments, /Object\.create\(null\)/, 'Maps must avoid prototype collisions');
  assert.match(dcNoComments, /generateArticleId_/, 'Must hash IDs instead of leaking Drive File IDs');

  const mcCode = fs.readFileSync(mcPath, 'utf8');
  const sandbox = {};
  vm.runInNewContext(mcCode, sandbox);
  const rendered = sandbox.convertMarkdownToHtml(
    '## 見出し\n\n- [安全なリンク](https://example.com) と [危険なリンク](javascript:alert(1))\n- テキスト中の \u0000LINK0\u0000 と <b>生タグ</b>'
  );
  assert.match(rendered, /<h2>見出し<\/h2>/);
  assert.match(rendered, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">安全なリンク<\/a>/);
  assert.doesNotMatch(rendered, /<a\b[^>]*href="javascript:/i);
  assert.match(rendered, /&lt;b&gt;生タグ&lt;\/b&gt;/);
  assert.doesNotMatch(rendered, /\u0000/);
});
