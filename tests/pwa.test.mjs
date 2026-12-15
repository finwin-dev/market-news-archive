/**
 * @fileoverview Regression tests for Issue #5: index.html must reference the tracked
 * manifest.webmanifest and apple-touch-icon.png (same-origin, already allowed by the CSP).
 * Run with: node --test tests/pwa.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function linkHref(rel) {
  const m = new RegExp('<link\\s+rel="' + rel + '"\\s+href="([^"]*)"').exec(html);
  return m ? m[1] : null;
}

function directive(name) {
  const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(html);
  assert.ok(csp, 'CSP meta tag must exist');
  const d = csp[1].split(';').map(s => s.trim()).find(s => s.startsWith(name + ' '));
  return d ? d.split(/\s+/).slice(1) : [];
}

test('index.html links the manifest and apple-touch-icon as same-origin files, not data: URIs', () => {
  assert.equal(linkHref('manifest'), 'manifest.webmanifest');
  assert.equal(linkHref('apple-touch-icon'), 'apple-touch-icon.png');
});

test('referenced manifest/icon are same-origin, and manifest-src permits only self (no data:)', () => {
  assert.deepEqual(directive('manifest-src'), ["'self'"]);
  assert.ok(directive('img-src').includes("'self'"));
});

test('index.html uses mobile-web-app-capable instead of deprecated apple-mobile-web-app-capable', () => {
  assert.match(html, /<meta\s+name="mobile-web-app-capable"\s+content="yes"\s*\/>/);
  assert.doesNotMatch(html, /apple-mobile-web-app-capable/);
});

test('manifest.webmanifest is valid and its icons exist with the declared size', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name && manifest.short_name);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  for (const icon of manifest.icons) {
    assert.doesNotMatch(icon.src, /^[a-z]+:|^\/\//i, 'icon src must be a relative same-origin path');
    const file = fs.readFileSync(path.join(ROOT, icon.src));
    if (icon.type === 'image/png') {
      assert.equal(file.subarray(1, 4).toString('latin1'), 'PNG');
      assert.equal(icon.sizes, file.readUInt32BE(16) + 'x' + file.readUInt32BE(20));
    }
  }
});

test('apple-touch-icon.png is a 180x180 PNG', () => {
  const file = fs.readFileSync(path.join(ROOT, 'apple-touch-icon.png'));
  assert.equal(file.subarray(1, 4).toString('latin1'), 'PNG');
  assert.equal(file.readUInt32BE(16), 180);
  assert.equal(file.readUInt32BE(20), 180);
});
