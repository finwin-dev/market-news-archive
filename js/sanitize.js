/**
 * @fileoverview Security boundary for untrusted HTML, URLs, and path segments.
 *
 * SECURITY INVARIANTS:
 * 1. Allowlist-only HTML sanitization: never rely on a denylist.
 * 2. Reconstruct DOM nodes cleanly into a DocumentFragment to prevent mXSS
 *    (double-parsing) and nested <template>/<svg>/<math> bypasses.
 * 3. Only allow http://, https://, and in-page #fragment URLs on <a> tags.
 * 4. Validate monthly chunk identifiers strictly against /^\d{4}-(0[1-9]|1[0-2])$/.
 */

/** Tags permitted inside rendered article bodies. */
export const ALLOWED_TAGS = Object.freeze(new Set([
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'P', 'BR', 'HR',
  'UL', 'OL', 'LI',
  'STRONG', 'B', 'EM', 'I', 'CODE', 'PRE', 'BLOCKQUOTE',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
  'A', 'DIV', 'SPAN'
]));

/** Tags whose entire subtree (including text content) must be dropped. */
export const DROP_SUBTREE_TAGS = Object.freeze(new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'APPLET',
  'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'NOFRAMES',
  'HEAD', 'TITLE', 'META', 'LINK', 'BASE',
  'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION'
]));

/** CSS classes permitted on sanitized wrapper elements. */
const ALLOWED_DIV_CLASSES = Object.freeze(new Set(['table-wrap']));

/**
 * Escapes HTML special characters for safe interpolation in text/attribute contexts.
 * @param {unknown} s
 * @returns {string}
 */
export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates that a URL is safe for <a href>.
 * Rejects javascript:, data:, vbscript:, protocol-relative //, and control chars.
 * @param {unknown} rawUrl
 * @returns {string | null} Trimmed safe URL or null if rejected
 */
export function sanitizeHref(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const cleaned = rawUrl.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) return null;
  if (cleaned.startsWith('#')) {
    return /^#[A-Za-z0-9_-]+$/.test(cleaned) ? cleaned : null;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch (_) {
    return null;
  }
  return null;
}

/**
 * Validates a monthly JSON chunk key (e.g., "2026-12") to prevent path traversal.
 * @param {unknown} monthKey
 * @returns {boolean}
 */
export function isValidMonthKey(monthKey) {
  return typeof monthKey === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey);
}

/**
 * Recursively clones only allowlisted elements and attributes into a clean DOM node.
 * @param {Node} sourceNode
 * @param {Document} doc
 * @returns {Node | null}
 */
function sanitizeNode(sourceNode, doc) {
  if (sourceNode.nodeType === 3) {
    return doc.createTextNode(sourceNode.nodeValue || '');
  }
  if (sourceNode.nodeType !== 1) {
    return null;
  }

  const tag = String(sourceNode.tagName || '').toUpperCase();
  if (DROP_SUBTREE_TAGS.has(tag)) {
    return null;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    for (const child of Array.from(sourceNode.childNodes)) {
      const cleanChild = sanitizeNode(child, doc);
      if (cleanChild) frag.appendChild(cleanChild);
    }
    return frag;
  }

  const cleanEl = doc.createElement(tag.toLowerCase());

  if (tag === 'A') {
    const safeHref = sanitizeHref(sourceNode.getAttribute('href'));
    if (safeHref) {
      cleanEl.setAttribute('href', safeHref);
      if (safeHref.startsWith('http://') || safeHref.startsWith('https://')) {
        cleanEl.setAttribute('target', '_blank');
        cleanEl.setAttribute('rel', 'noopener noreferrer');
      }
    }
  } else if (tag === 'DIV') {
    const cls = (sourceNode.getAttribute('class') || '').trim();
    if (ALLOWED_DIV_CLASSES.has(cls)) {
      cleanEl.setAttribute('class', cls);
    }
  } else if (tag === 'TH' || tag === 'TD') {
    const colspan = sourceNode.getAttribute('colspan');
    const rowspan = sourceNode.getAttribute('rowspan');
    if (colspan && /^\d{1,2}$/.test(colspan)) cleanEl.setAttribute('colspan', colspan);
    if (rowspan && /^\d{1,2}$/.test(rowspan)) cleanEl.setAttribute('rowspan', rowspan);
  }

  for (const child of Array.from(sourceNode.childNodes)) {
    const cleanChild = sanitizeNode(child, doc);
    if (cleanChild) cleanEl.appendChild(cleanChild);
  }

  return cleanEl;
}

/**
 * Parses dirty HTML into an inert <template> and reconstructs a clean DocumentFragment.
 * @param {string} dirtyHtml
 * @param {Document} [doc=document]
 * @returns {DocumentFragment}
 */
export function sanitizeToFragment(dirtyHtml, doc = document) {
  const template = doc.createElement('template');
  template.innerHTML = String(dirtyHtml || '');

  const out = doc.createDocumentFragment();
  for (const child of Array.from(template.content.childNodes)) {
    const clean = sanitizeNode(child, doc);
    if (clean) out.appendChild(clean);
  }
  return out;
}

/**
 * Returns sanitized HTML as a string (wrapper around sanitizeToFragment).
 * @param {string} dirtyHtml
 * @param {Document} [doc=document]
 * @returns {string}
 */
export function sanitizeHtml(dirtyHtml, doc = document) {
  const wrapper = doc.createElement('div');
  wrapper.appendChild(sanitizeToFragment(dirtyHtml, doc));
  return wrapper.innerHTML;
}
