/**
 * @fileoverview Execution tests for js/sanitize.js (Issue #6): runs sanitizeToFragment() /
 * sanitizeHtml() against XSS payloads instead of only checking the static tag sets.
 * Run with: node --test tests/sanitize.test.mjs
 *
 * Uses the dependency-free stand-in DOM in tests/helpers/mini-dom.mjs (not a real browser parser),
 * so it covers the sanitizer's allowlist logic, not browser parser-differential (mXSS) quirks.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLOWED_TAGS,
  sanitizeHref,
  sanitizeHtml,
  sanitizeToFragment
} from '../js/sanitize.js';
import { createMiniDocument, walk } from './helpers/mini-dom.mjs';

const doc = createMiniDocument();
const clean = html => sanitizeHtml(html, doc);

/** Every attribute name the sanitizer is allowed to emit, per element. */
const ALLOWED_ATTRS = {
  A: new Set(['href', 'target', 'rel']),
  DIV: new Set(['class']),
  TH: new Set(['colspan', 'rowspan']),
  TD: new Set(['colspan', 'rowspan'])
};

/** Asserts the invariants that must hold for ANY sanitized output. */
function assertSafeTree(fragment, label) {
  walk(fragment, node => {
    assert.notEqual(node.nodeType, 8, label + ': comments must not survive');
    if (node.nodeType !== 1) return;
    assert.ok(ALLOWED_TAGS.has(node.tagName), label + ': disallowed element <' + node.tagName + '> survived');
    const allowed = ALLOWED_ATTRS[node.tagName] || new Set();
    for (const name of node.attributes.keys()) {
      assert.ok(allowed.has(name), label + ': attribute "' + name + '" on <' + node.tagName + '> must be dropped');
      assert.ok(!name.startsWith('on'), label + ': event handler attribute survived');
    }
    if (node.tagName === 'A' && node.getAttribute('href') !== null) {
      assert.match(node.getAttribute('href'), /^(https?:\/\/|#)/i, label + ': unsafe href survived');
    }
  });
}

const PAYLOADS = [
  '<script>alert(1)<\/script>',
  '<SCRIPT SRC=//evil.example/x.js><\/SCRIPT>',
  '<img src=x onerror=alert(1)>',
  '<img src="x" onerror="alert(1)" />',
  '<svg onload=alert(1)><script>alert(2)<\/script></svg>',
  '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
  '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<iframe srcdoc="<script>alert(1)<\/script>"></iframe>',
  '<object data="javascript:alert(1)"></object>',
  '<embed src="javascript:alert(1)">',
  '<form action="javascript:alert(1)"><input name=a><button formaction="javascript:alert(2)">go</button></form>',
  '<base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example"><link rel=stylesheet href=//evil.example/x.css>',
  '<style>body{background:url(javascript:alert(1))}</style>',
  '<template><script>alert(1)<\/script></template>',
  '<noscript><img src=x onerror=alert(1)></noscript>',
  '<a href="javascript:alert(1)">x</a>',
  '<a href="JaVaScRiPt:alert(1)">x</a>',
  '<a href="&#106;avascript:alert(1)">x</a>',
  '<a href="jav&#x09;ascript:alert(1)">x</a>',
  '<a href="  javascript:alert(1)">x</a>',
  '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  '<a href="//evil.example/phish">x</a>',
  '<a href="https://example.com" onclick="alert(1)" onmouseover=alert(2) style="position:fixed">x</a>',
  '<p onclick="alert(1)" style="x:y" id="a" class="b" data-x="1" formaction="x">text</p>',
  '<div class="table-wrap evil" onclick="alert(1)"><table><tr><td colspan="2" onclick="x">c</td></tr></table></div>',
  '<b onmouseover=alert(1)>bold</b><!-- <script>alert(1)<\/script> -->',
  '<a href="https://example.com/"><img src=x onerror=alert(1)></a>',
  '<<script>script>alert(1)<<\/script>/script>',
  '<marquee onstart=alert(1)>x</marquee><details open ontoggle=alert(1)>y</details>'
];

test('sanitizeHtml: every XSS payload yields a tree with only allowlisted tags/attributes', () => {
  for (const payload of PAYLOADS) {
    assertSafeTree(sanitizeToFragment(payload, doc), payload);
  }
});

test('sanitizeHtml: output contains no script/handler/javascript: strings for any payload', () => {
  for (const payload of PAYLOADS) {
    const out = clean(payload);
    assert.doesNotMatch(out, /<\s*(script|svg|math|iframe|object|embed|form|input|button|style|template|base|meta|link|img)\b/i, payload);
    assert.doesNotMatch(out, /\son\w+\s*=/i, payload);
    assert.doesNotMatch(out, /javascript:|vbscript:|data:text/i, payload);
  }
});

test('sanitizeHtml: sanitizing is idempotent (re-sanitizing output changes nothing)', () => {
  for (const payload of PAYLOADS) {
    const once = clean(payload);
    assert.equal(clean(once), once, payload);
  }
});

test('DROP_SUBTREE tags are removed together with their text content', () => {
  assert.equal(clean('before<script>alert(1)<\/script>after'), 'beforeafter');
  assert.equal(clean('<style>.x{color:red}</style>ok'), 'ok');
  assert.equal(clean('<svg><text>secret-svg</text></svg>ok'), 'ok');
  assert.equal(clean('<math><mi>secret-math</mi></math>ok'), 'ok');
  assert.equal(clean('<iframe>secret-iframe</iframe>ok'), 'ok');
  assert.equal(clean('<form><input value=secret-input><button>secret-button</button></form>ok'), 'ok');
  assert.equal(clean('<template><p>secret-template</p></template>ok'), 'ok');
  assert.equal(clean('<head><title>secret-title</title></head>ok'), 'ok');
});

test('unknown elements are unwrapped: text and allowlisted children are kept, attributes are not', () => {
  assert.equal(clean('<font color="red" onclick="x">hello <b>bold</b></font>'), 'hello <b>bold</b>');
  assert.equal(clean('<center><span>kept</span></center>'), '<span>kept</span>');
  assert.equal(clean('<img src=x onerror=alert(1)>text'), 'text');
});

test('text content is re-created as text, so escaped markup stays inert text', () => {
  const out = clean('&lt;script&gt;alert(1)&lt;/script&gt; &amp; <p>a &lt; b</p>');
  assert.equal(out, '&lt;script&gt;alert(1)&lt;/script&gt; &amp; <p>a &lt; b</p>');
  const frag = sanitizeToFragment('&lt;img src=x onerror=alert(1)&gt;', doc);
  assert.equal(frag.childNodes.length, 1);
  assert.equal(frag.childNodes[0].nodeType, 3);
});

test('<a>: only http(s) and simple #fragment hrefs survive; external links get target/rel', () => {
  assert.equal(
    clean('<a href="https://example.com/a?b=1" target="_self" rel="opener">x</a>'),
    '<a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer">x</a>'
  );
  assert.equal(
    clean('<a href="http://example.com/">x</a>'),
    '<a href="http://example.com/" target="_blank" rel="noopener noreferrer">x</a>'
  );
  assert.equal(clean('<a href="#sec-1">x</a>'), '<a href="#sec-1">x</a>');
  assert.equal(clean('<a href="#bad frag!">x</a>'), '<a>x</a>');
  for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', 'ftp://example.com', '/relative/path', '']) {
    assert.equal(clean('<a href="' + bad + '">x</a>'), '<a>x</a>', 'href=' + JSON.stringify(bad));
  }
  assert.equal(clean('<a>no href</a>'), '<a>no href</a>');
});

test('<a>: entity- and control-character-obfuscated javascript: URLs are rejected', () => {
  for (const html of [
    '<a href="&#106;avascript:alert(1)">x</a>',
    '<a href="jav&#x09;ascript:alert(1)">x</a>',
    '<a href="jav&#10;ascript:alert(1)">x</a>',
    '<a href="&#x6A;&#x61;vascript:alert(1)">x</a>',
    '<a href="\u0001javascript:alert(1)">x</a>'
  ]) {
    assert.equal(clean(html), '<a>x</a>', html);
  }
});

test('<div>: only the table-wrap class is kept; other classes and attributes are dropped', () => {
  assert.equal(clean('<div class="table-wrap">t</div>'), '<div class="table-wrap">t</div>');
  assert.equal(clean('<div class="  table-wrap  ">t</div>'), '<div class="table-wrap">t</div>');
  assert.equal(clean('<div class="table-wrap evil">t</div>'), '<div>t</div>');
  assert.equal(clean('<div class="x" id="y" style="z:1">t</div>'), '<div>t</div>');
});

test('<th>/<td>: colspan/rowspan accept only 1-2 digit integers', () => {
  assert.equal(clean('<table><tr><td colspan="2" rowspan="3">c</td></tr></table>'), '<table><tr><td colspan="2" rowspan="3">c</td></tr></table>');
  assert.equal(clean('<table><tr><th colspan="999">c</th></tr></table>'), '<table><tr><th>c</th></tr></table>');
  assert.equal(clean('<table><tr><td colspan="2;x" rowspan="-1">c</td></tr></table>'), '<table><tr><td>c</td></tr></table>');
});

test('comments are dropped and allowlisted structure/formatting is preserved', () => {
  assert.equal(clean('<p>a<!-- hidden --><strong>b</strong></p>'), '<p>a<strong>b</strong></p>');
  assert.equal(
    clean('<h2>T</h2><ul><li>one</li><li>two</li></ul><blockquote>q</blockquote><pre><code>x</code></pre><hr>'),
    '<h2>T</h2><ul><li>one</li><li>two</li></ul><blockquote>q</blockquote><pre><code>x</code></pre><hr>'
  );
});

test('empty and non-string input produce empty output', () => {
  assert.equal(clean(''), '');
  assert.equal(clean(null), '');
  assert.equal(clean(undefined), '');
  assert.equal(sanitizeToFragment('', doc).childNodes.length, 0);
});

test('sanitizeToFragment defaults to the global document and returns a detached clean fragment', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  try {
    const frag = sanitizeToFragment('<p onclick="x">hi</p><script>alert(1)<\/script>');
    assert.equal(frag.childNodes.length, 1);
    assert.equal(frag.childNodes[0].tagName, 'P');
    assert.equal(frag.childNodes[0].attributes.size, 0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  }
});

test('sanitizeHref (executed): accepts http/https/#fragment and rejects everything else', () => {
  assert.equal(sanitizeHref('https://example.com/x'), 'https://example.com/x');
  assert.equal(sanitizeHref('  http://example.com  '), 'http://example.com/');
  assert.equal(sanitizeHref('#top'), '#top');
  for (const bad of ['javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', '//x.example', '#a b', '#', '', '   ', null, undefined, 42, {}]) {
    assert.equal(sanitizeHref(bad), null, String(bad));
  }
});
